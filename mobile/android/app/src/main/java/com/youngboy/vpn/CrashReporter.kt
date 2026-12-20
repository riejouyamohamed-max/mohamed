package com.youngboy.vpn

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.util.Log
import com.youngboy.vpn.engine.TunnelLog
import java.io.File

/**
 * Rend les fermetures inattendues visibles :
 *  - exception Java non rattrapée : trace écrite dans crash.log + dans l'onglet Logs, affichée au prochain lancement ;
 *  - exception dans un de nos threads de fond (« yb-… ») : journalisée et ignorée, l'app ne se ferme plus ;
 *  - plantage natif / kill système (Android 11+) : motif lu via ApplicationExitInfo au prochain lancement.
 */
object CrashReporter {
    private const val FILE = "crash.log"
    @Volatile private var installed = false

    fun install(context: Context) {
        if (installed) return
        installed = true
        val app = context.applicationContext
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            val trace = Log.getStackTraceString(error).take(3000)
            runCatching { TunnelLog.e("CRASH (thread ${thread.name}) : ${error.javaClass.simpleName} : ${error.message}\n$trace") }
            if (thread.name.startsWith("yb-")) {
                // Thread de fond du tunnel : on n'arrête pas toute l'application pour ça.
                return@setDefaultUncaughtExceptionHandler
            }
            runCatching {
                File(app.filesDir, FILE).writeText("${error.javaClass.simpleName} : ${error.message}\n(thread ${thread.name})\n$trace")
            }
            previous?.uncaughtException(thread, error)
        }
    }

    /** Message à afficher au lancement si la session précédente s'est mal terminée, sinon null. */
    fun consumePreviousProblem(context: Context): String? {
        val app = context.applicationContext
        val f = File(app.filesDir, FILE)
        if (f.exists()) {
            val text = runCatching { f.readText() }.getOrDefault("")
            runCatching { f.delete() }
            if (text.isNotBlank()) {
                TunnelLog.e("Fermeture précédente (exception Java) :\n$text")
                return "L'application s'est fermée : ${text.lineSequence().first().take(200)}"
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            runCatching {
                val am = app.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
                val last = am.getHistoricalProcessExitReasons(app.packageName, 0, 1).firstOrNull() ?: return null
                val label = when (last.reason) {
                    ApplicationExitInfo.REASON_CRASH_NATIVE -> "plantage natif (tun2socks / lib C)"
                    ApplicationExitInfo.REASON_CRASH -> "exception Java"
                    ApplicationExitInfo.REASON_ANR -> "application ne répond plus (ANR)"
                    ApplicationExitInfo.REASON_SIGNALED -> "signal système"
                    ApplicationExitInfo.REASON_LOW_MEMORY -> "manque de mémoire"
                    ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "échec d'initialisation"
                    ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "ressources excessives"
                    else -> return null
                }
                val msg = "Dernière fermeture : $label · ${last.description ?: "sans détail"}"
                TunnelLog.e(msg)
                if (last.reason == ApplicationExitInfo.REASON_CRASH_NATIVE || last.reason == ApplicationExitInfo.REASON_SIGNALED) {
                    dumpNativeHints()
                }
                return msg
            }
        }
        return null
    }

    /** Relit le logcat de l'appli (signal fatal, abort JNI, hev/tun2socks) et l'écrit dans l'onglet Logs. */
    private fun dumpNativeHints() {
        Thread({
            runCatching {
                val proc = ProcessBuilder("logcat", "-d", "-t", "1500", "-v", "brief").redirectErrorStream(true).start()
                val keys = listOf("Fatal signal", "SIGSEGV", "SIGABRT", "SIGBUS", "Abort message", "JNI DETECTED",
                    "hev", "tun2socks", "TProxy", "UnsatisfiedLink", "RegisterNatives", "backtrace", "#00", "#01", "#02", "#03")
                val hits = proc.inputStream.bufferedReader().useLines { seq ->
                    seq.filter { l -> keys.any { l.contains(it, ignoreCase = true) } }.toList()
                }
                runCatching { proc.destroy() }
                if (hits.isEmpty()) {
                    TunnelLog.w("Diagnostic natif : aucune ligne utile dans le logcat (déjà purgé).")
                } else {
                    TunnelLog.e("Diagnostic natif (logcat) :\n" + hits.takeLast(30).joinToString("\n") { it.take(220) })
                }
            }.onFailure { TunnelLog.w("Diagnostic natif indisponible : ${it.message}") }
        }, "yb-diag").start()
    }
}
