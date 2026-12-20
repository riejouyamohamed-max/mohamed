package com.youngboy.vpn.engine

import android.content.Context
import android.os.Build
import java.io.File
import java.lang.reflect.Method
import java.lang.reflect.Modifier
import java.util.zip.ZipFile

/**
 * Lit, DANS le fichier .so, les noms et signatures JNI que la bibliothèque native va enregistrer
 * (RegisterNatives dans JNI_OnLoad), et les compare aux méthodes `native` réellement déclarées par
 * la classe Kotlin, AVANT System.loadLibrary.
 *
 * Pourquoi : si une seule paire (nom, signature) ne correspond pas, RegisterNatives échoue avec
 * NoSuchMethodError, JNI_OnLoad continue avec une exception en attente, et ART abort() tout le
 * processus (SIGABRT, impossible à rattraper). Ici on lève à la place une UnsatisfiedLinkError
 * ordinaire, déjà gérée par YoungBoyVpnService, avec le détail complet de la différence.
 *
 * Méthode : le .so est parcouru comme une suite de chaînes C (terminées par \0). Chaque nom
 * `TProxy…` est suivi dans la table de chaînes de sa signature `(…)…`. Le compilateur fusionne les
 * chaînes identiques (ex. « ()Z » pour Stop et IsRunning) : une signature absente juste après un nom
 * veut donc dire « partagée », pas « manquante », et n'est jamais comptée comme une erreur.
 * Les noms, eux, sont toujours présents : un nom de la lib absent de la classe est une erreur
 * (RegisterNatives exige que CHAQUE méthode de sa table existe), un nom attendu absent de la lib
 * est seulement signalé (la méthode échouerait à l'appel, pas au chargement).
 *
 * Ne lève jamais autre chose qu'UnsatisfiedLinkError ; si le .so est illisible, on laisse passer
 * (on ne bloque pas une lib peut-être valide sur une impossibilité de lecture).
 */
object NativeSignatureGuard {

    data class Report(
        /** nom → signature lue dans le .so (null = signature fusionnée avec une autre chaîne). */
        val inLib: Map<String, String?>,
        /** nom → signature JNI calculée depuis la classe (méthodes `native` uniquement). */
        val inClass: Map<String, String>,
        val problems: List<String>,
        val source: String,
    ) {
        val ok get() = problems.isEmpty()
    }

    private const val MAX_BYTES = 16 * 1024 * 1024
    private val NAME_RE = Regex("^TProxy[A-Za-z0-9_]*$")
    private const val T = """(?:\[*(?:[BCDFIJSZ]|L[A-Za-z0-9_/$]+;))"""
    private val SIG_RE = Regex("^\\($T*\\)(?:V|$T)$")

    /**
     * @param className classe Java/Kotlin qui déclare les `external fun` (ex. "hev.htproxy.TProxyService")
     * @param libName   nom sans « lib » ni « .so » (ex. "hev-socks5-tunnel")
     * @throws UnsatisfiedLinkError si une différence certaine est trouvée.
     */
    fun check(context: Context, className: String, libName: String): Report? {
        val bytes = readLib(context, libName) ?: run {
            TunnelLog.w("garde JNI : lib$libName.so illisible, vérification ignorée")
            return null
        }
        val inLib = extractTProxyTable(bytes.first)
        // initialize = false : on lit la classe SANS exécuter son <clinit> (donc sans System.loadLibrary).
        val inClass = nativeMethodsOf(Class.forName(className, false, javaClass.classLoader))

        val problems = mutableListOf<String>()
        for ((name, sig) in inLib) {
            val declared = inClass[name]
            when {
                declared == null ->
                    problems += "la lib enregistre « $name${sig ?: ""} » mais la classe n'a pas de méthode native « $name »"
                sig != null && sig != declared ->
                    problems += "« $name » : la lib attend $sig, la classe déclare $declared"
            }
        }
        for (name in inClass.keys) {
            if (name !in inLib) TunnelLog.w("garde JNI : « $name » déclarée en Kotlin mais absente de la lib (appel impossible)")
        }

        val report = Report(inLib, inClass, problems, bytes.second)
        TunnelLog.i("garde JNI : lecture de ${bytes.second}")
        for ((n, s) in inLib) TunnelLog.i("  lib   : $n ${s ?: "(signature fusionnée)"}")
        for ((n, s) in inClass) TunnelLog.i("  classe: $n $s")
        if (!report.ok) {
            val msg = "signatures JNI incompatibles avec lib$libName.so : " + problems.joinToString(" ; ")
            TunnelLog.e("garde JNI : $msg")
            throw UnsatisfiedLinkError(msg)
        }
        TunnelLog.i("garde JNI : signatures compatibles")
        return report
    }

    // ---- lecture du .so -------------------------------------------------------------------

    private fun readLib(context: Context, libName: String): Pair<ByteArray, String>? {
        val file = "lib$libName.so"
        runCatching {
            val f = File(context.applicationInfo.nativeLibraryDir, file)
            if (f.isFile && f.length() in 1..MAX_BYTES) return f.readBytes() to f.absolutePath
        }
        // Libs non extraites : on les lit directement dans l'APK.
        runCatching {
            ZipFile(context.applicationInfo.sourceDir).use { zip ->
                for (abi in Build.SUPPORTED_ABIS) {
                    val e = zip.getEntry("lib/$abi/$file") ?: continue
                    if (e.size in 1..MAX_BYTES) {
                        return zip.getInputStream(e).use { it.readBytes() } to "APK:lib/$abi/$file"
                    }
                }
            }
        }
        return null
    }

    /** Toutes les chaînes C imprimables (≥ 3 car.) du fichier, dans l'ordre où elles y apparaissent. */
    internal fun cStrings(b: ByteArray): List<String> {
        val out = ArrayList<String>()
        var start = -1
        for (i in b.indices) {
            val c = b[i].toInt() and 0xFF
            if (c in 0x20..0x7E) {
                if (start < 0) start = i
            } else {
                if (c == 0 && start >= 0 && i - start >= 3) out += String(b, start, i - start, Charsets.ISO_8859_1)
                start = -1
            }
        }
        return out
    }

    /** nom `TProxy…` → signature qui le suit dans la table de chaînes (ou null si elle est fusionnée). */
    internal fun extractTProxyTable(b: ByteArray): Map<String, String?> {
        val strings = cStrings(b)
        val table = LinkedHashMap<String, String?>()
        for ((i, s) in strings.withIndex()) {
            if (!NAME_RE.matches(s)) continue
            val next = strings.getOrNull(i + 1)
            val sig = if (next != null && SIG_RE.matches(next)) next else null
            // Un nom peut apparaître plusieurs fois (ex. dans une table de symboles) : on garde l'occurrence qui a une signature.
            if (table[s] == null) table[s] = sig
        }
        // Le nom de la classe (« TProxyService ») est une chaîne comme les autres : ce n'est pas une méthode.
        table.remove("TProxyService")
        return table
    }

    // ---- classe Kotlin ----------------------------------------------------------------------

    private fun nativeMethodsOf(c: Class<*>): Map<String, String> =
        c.declaredMethods.filter { Modifier.isNative(it.modifiers) }.associate { it.name to descriptor(it) }

    private fun descriptor(m: Method): String =
        m.parameterTypes.joinToString("", "(", ")") { jni(it) } + jni(m.returnType)

    private fun jni(t: Class<*>): String = when {
        t == Void.TYPE -> "V"
        t == java.lang.Boolean.TYPE -> "Z"
        t == java.lang.Byte.TYPE -> "B"
        t == java.lang.Character.TYPE -> "C"
        t == java.lang.Short.TYPE -> "S"
        t == java.lang.Integer.TYPE -> "I"
        t == java.lang.Long.TYPE -> "J"
        t == java.lang.Float.TYPE -> "F"
        t == java.lang.Double.TYPE -> "D"
        t.isArray -> "[" + jni(t.componentType!!)
        else -> "L" + t.name.replace('.', '/') + ";"
    }
}
