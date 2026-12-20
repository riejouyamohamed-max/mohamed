package com.youngboy.vpn.engine

import android.content.Context
import android.os.ParcelFileDescriptor
import hev.htproxy.TProxyService
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Fait passer TOUT le TCP du TUN Android dans le proxy SOCKS5 local (SshPayloadClient, port 10808),
 * donc dans le tunnel SSH. S'appuie sur hev-socks5-tunnel (pile lwIP en espace utilisateur).
 *
 *  - TCP  : chaque connexion du téléphone devient un CONNECT SOCKS5 → canal direct-tcpip SSH.
 *  - DNS  : « mapdns ». Une requête DNS UDP vers [DNS_ADDR] reçoit une fausse IP (198.18.0.0/15) ;
 *           quand l'appli se connecte à cette IP, tun2socks envoie le NOM au SOCKS5 et c'est le
 *           serveur SSH qui le résout. Aucune fuite DNS, aucun paquet DNS à relayer à la main.
 *  - UDP  : transporté seulement si [start] reçoit udp = true (moteur Hysteria : SOCKS5 UDP ASSOCIATE).
 *
 * ANTI-PLANTAGE : un plantage natif (SIGSEGV) ne peut pas être rattrapé en Java. Avant chaque
 * démarrage natif on pose un marqueur ; s'il est encore là au lancement suivant, c'est que la
 * session précédente a planté dans la lib → on passe automatiquement à la variante de
 * configuration suivante (0 = normale, 1 = prudente, 2 = minimale sans mapdns).
 * Le marqueur est effacé dès que tun2socks a tenu [STABLE_AFTER_MS] ou à l'arrêt propre.
 */
object Tun2Socks {
    const val TUN_IPV4 = "10.88.0.2"
    const val DNS_ADDR = "10.88.0.3"
    const val MTU = 1500
    const val MAX_VARIANT = 2
    private const val STABLE_AFTER_MS = 15_000L
    private const val PREFS = "tun2socks_guard"

    private val running = AtomicBoolean(false)

    /** Variante retenue pour la session en cours (-1 = pas encore décidée). */
    @Volatile private var sessionVariant = -1

    fun mtuFor(variant: Int): Int = if (variant >= 1) 1400 else MTU

    /** Variante 2 : pas de mapdns, donc DNS public (DoT via « DNS privé » d'Android, qui passe en TCP dans le tunnel). */
    fun dnsFor(variant: Int): String = if (variant >= 2) "1.1.1.1" else DNS_ADDR

    /** Décide (une fois par session) quelle variante utiliser, en détectant un plantage au démarrage précédent. */
    @Synchronized
    fun variantFor(context: Context): Int {
        if (sessionVariant >= 0) return sessionVariant
        val p = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        var v = p.getInt("variant", 0).coerceIn(0, MAX_VARIANT)
        if (p.getBoolean("starting", false)) {
            val next = (v + 1).coerceAtMost(MAX_VARIANT)
            TunnelLog.w("Plantage de tun2socks détecté au démarrage précédent → variante $v abandonnée, essai variante $next")
            v = next
            p.edit().putInt("variant", v).putBoolean("starting", false).commit()
        }
        sessionVariant = v
        TunnelLog.i("tun2socks : variante de configuration $v" + when (v) {
            0 -> " (normale)"
            1 -> " (prudente : MTU 1400, tampons explicites)"
            else -> " (minimale : sans mapdns, DNS 1.1.1.1 — activez « DNS privé » automatique d'Android)"
        })
        return v
    }

    @Synchronized
    fun start(context: Context, tun: ParcelFileDescriptor, socksPort: Int, udp: Boolean = false) {
        if (running.get()) return
        val variant = variantFor(context)
        val cfg = File(context.filesDir, "tun2socks.yml")
        val cfgText = buildConfig(socksPort, udp, variant)
        cfg.writeText(cfgText)
        // Étapes journalisées une par une : la DERNIÈRE ligne visible après un plantage dit où ça casse.
        val libs = runCatching {
            File(context.applicationInfo.nativeLibraryDir).list()?.filter { it.contains("hev") || it.contains("hysteria") }
        }.getOrNull()
        TunnelLog.i("tun2socks [1/4] ABI ${android.os.Build.SUPPORTED_ABIS.joinToString()} · libs natives : ${libs ?: "(dossier illisible : libs dans l'APK, extraction désactivée)"}")
        TunnelLog.d("tun2socks config :\n$cfgText")
        TunnelLog.i("tun2socks [2/4] lecture des signatures JNI dans libhev-socks5-tunnel.so puis chargement...")
        // Lève UnsatisfiedLinkError (rattrapable) au lieu de laisser ART abort() sur un NoSuchMethodError.
        NativeSignatureGuard.check(context, "hev.htproxy.TProxyService", "hev-socks5-tunnel")
        try {
            Class.forName("hev.htproxy.TProxyService")
        } catch (t: Throwable) {
            TunnelLog.e("tun2socks : chargement impossible : ${t.javaClass.simpleName} : ${t.message}")
            throw t
        }
        TunnelLog.i("tun2socks [3/4] bibliothèque chargée, enregistrement JNI OK")
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        // Marqueur posé de façon SYNCHRONE avant d'entrer dans la lib native.
        prefs.edit().putBoolean("starting", true).commit()
        // hev reçoit SON PROPRE descripteur (dup + detach) : il peut le fermer à l'arrêt sans toucher
        // à celui que garde le service, d'où pas de double close sur un numéro de fd réutilisé.
        val fd = tun.dup().detachFd()
        TunnelLog.i("tun2socks [4/4] appel natif TProxyStartService (fd=$fd)...")
        if (!TProxyService.TProxyStartService(cfg.absolutePath, fd)) {
            prefs.edit().putBoolean("starting", false).commit()
            // fd NON fermé ici : hev en a peut-être déjà pris possession (un double close fait abort() via fdsan).
            throw UnsatisfiedLinkError("TProxyStartService a renvoyé false (config tun2socks refusée ou déjà lancé)")
        }
        running.set(true)
        TunnelLog.i("tun2socks lancé (variante $variant), surveillance de stabilité ${STABLE_AFTER_MS / 1000} s...")
        Thread({
            runCatching { Thread.sleep(STABLE_AFTER_MS) }
            if (running.get()) {
                prefs.edit().putBoolean("starting", false).commit()
                TunnelLog.i("tun2socks stable (variante $variant)")
            }
        }, "yb-t2s-guard").apply { isDaemon = true }.start()
    }

    @Synchronized
    fun stop(context: Context? = null) {
        // Rien lancé dans CE processus : on ne touche surtout pas au marqueur (il peut venir d'un plantage précédent).
        if (!running.getAndSet(false)) return
        // Arrêt propre : ce n'est pas un plantage, on efface le marqueur.
        context?.applicationContext?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            ?.edit()?.putBoolean("starting", false)?.commit()
        sessionVariant = -1
        TProxyService.TProxyStopService()
    }

    fun stats(): LongArray? =
        if (running.get()) runCatching { TProxyService.TProxyGetStats() }.getOrNull() else null

    private fun buildConfig(socksPort: Int, udp: Boolean, variant: Int): String = buildString {
        appendLine("tunnel:")
        appendLine("  mtu: ${mtuFor(variant)}")
        appendLine("  ipv4: $TUN_IPV4")
        appendLine("socks5:")
        appendLine("  port: $socksPort")
        appendLine("  address: 127.0.0.1")
        if (udp) appendLine("  udp: 'udp'")
        if (variant < 2) {
            appendLine("mapdns:")
            appendLine("  address: $DNS_ADDR")
            appendLine("  port: 53")
            appendLine("  network: 198.18.0.0")
            appendLine("  netmask: 255.254.0.0")
            appendLine("  cache-size: 10000")
        }
        appendLine("misc:")
        if (variant >= 1) {
            appendLine("  task-stack-size: 86016")
            appendLine("  tcp-buffer-size: 65536")
            appendLine("  connect-timeout: 10000")
            appendLine("  tcp-read-write-timeout: 300000")
            appendLine("  limit-nofile: 65535")
            appendLine("  log-file: stderr")
        }
        appendLine("  log-level: warn")
    }
}
