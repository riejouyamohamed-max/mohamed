package com.youngboy.vpn.engine

import android.content.Context
import com.youngboy.vpn.model.HysteriaConfig
import org.json.JSONObject
import java.io.File
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentLinkedDeque
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Moteur UDP Hysteria : lance le client officiel (binaire Go embarqué en libhysteria2.so / libhysteria1.so)
 * qui expose un proxy SOCKS5 local TCP + UDP. tun2socks ([Tun2Socks]) y envoie tout le trafic du TUN.
 *
 * Le processus tourne sous l'UID de l'appli, qui est exclue du VPN (addDisallowedApplication) :
 * son trafic UDP vers le serveur ne repasse donc jamais dans le TUN (pas de boucle).
 * Le saut de ports (début-fin) est géré par le client Hysteria lui-même.
 */
class HysteriaClient(private val context: Context) {

    private var process: Process? = null
    private var cfgFile: File? = null
    private val tail = ConcurrentLinkedDeque<String>()

    fun start(cfg: HysteriaConfig, socksPort: Int) {
        val binName = if (cfg.version == 1) "libhysteria1.so" else "libhysteria2.so"
        val bin = File(context.applicationInfo.nativeLibraryDir, binName)
        if (!bin.exists()) {
            throw IllegalStateException("Binaire Hysteria v${cfg.version} absent de l'APK ($binName).")
        }
        val (ext, body) = buildConfig(cfg, socksPort)
        val f = File(context.filesDir, "hysteria-client.$ext")
        f.writeText(body)
        f.setReadable(false, false)
        f.setReadable(true, true)
        cfgFile = f

        val cmd = if (cfg.version == 1) {
            listOf(bin.absolutePath, "-c", f.absolutePath, "client")
        } else {
            listOf(bin.absolutePath, "client", "-c", f.absolutePath)
        }
        TunnelLog.i("Lancement Hysteria v${cfg.version} → ${cfg.serverAddress()}")
        val p = ProcessBuilder(cmd)
            .directory(context.filesDir)
            .redirectErrorStream(true)
            .start()
        process = p

        thread(isDaemon = true, name = "yb-hysteria-log") {
            runCatching {
                p.inputStream.bufferedReader().forEachLine { line ->
                    val l = line.trim()
                    if (l.isEmpty()) return@forEachLine
                    tail.addLast(l.take(300))
                    while (tail.size > 20) tail.pollFirst()
                    TunnelLog.d("hysteria : ${l.take(200)}")
                }
            }
        }
    }

    fun isAlive(): Boolean = process?.isAlive == true

    /** Dernière ligne utile de la sortie du client (pour les messages d'erreur). */
    fun lastError(): String? {
        val errLine = tail.lastOrNull { it.contains("\"error\"") || it.contains("fatal", true) || it.contains("failed", true) }
        val l = errLine ?: tail.lastOrNull() ?: return null
        return runCatching { JSONObject(l).let { it.optString("msg") + " " + it.optString("error") }.trim() }
            .getOrDefault(l).ifBlank { l }.take(200)
    }

    /** Attend que le SOCKS5 local accepte les connexions (= client connecté au serveur). */
    fun awaitReady(timeoutMs: Long, socksPort: Int, cancelled: () -> Boolean): Boolean {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline && !cancelled()) {
            if (!isAlive()) return false
            val ok = runCatching {
                Socket().use { it.connect(InetSocketAddress("127.0.0.1", socksPort), 300) }
                true
            }.getOrDefault(false)
            if (ok) return true
            runCatching { Thread.sleep(200) }
        }
        return false
    }

    fun stop() {
        val p = process
        process = null
        if (p != null) {
            runCatching { p.destroy() }
            val done = runCatching { p.waitFor(1500, TimeUnit.MILLISECONDS) }.getOrDefault(false)
            if (!done) runCatching { p.destroyForcibly() }
        }
        runCatching { cfgFile?.delete() }
        cfgFile = null
    }

    companion object {
        /** Port local libre : évite tout conflit avec un client orphelin d'une session précédente. */
        fun pickFreePort(): Int = ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.1")).use { it.localPort }

        /** Retourne (extension, contenu) du fichier de config du client. */
        fun buildConfig(c: HysteriaConfig, socksPort: Int): Pair<String, String> =
            if (c.version == 1) "json" to buildV1(c, socksPort) else "yaml" to buildV2(c, socksPort)

        private fun q(v: String) = "\"" + v.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

        private fun buildV2(c: HysteriaConfig, socksPort: Int): String = buildString {
            appendLine("server: ${q(c.serverAddress())}")
            appendLine("auth: ${q(c.auth)}")
            appendLine("tls:")
            if (c.sni.isNotBlank()) appendLine("  sni: ${q(c.sni)}")
            appendLine("  insecure: ${c.insecure}")
            if (c.pinSha256.isNotBlank()) appendLine("  pinSHA256: ${q(c.pinSha256)}")
            if (c.obfsType.isNotBlank() && c.obfsPassword.isNotBlank()) {
                appendLine("obfs:")
                appendLine("  type: ${c.obfsType}")
                appendLine("  salamander:")
                appendLine("    password: ${q(c.obfsPassword)}")
            }
            if (c.upMbps > 0 || c.downMbps > 0) {
                appendLine("bandwidth:")
                if (c.upMbps > 0) appendLine("  up: ${c.upMbps} mbps")
                if (c.downMbps > 0) appendLine("  down: ${c.downMbps} mbps")
            }
            if (c.isPortHopping) {
                appendLine("transport:")
                appendLine("  type: udp")
                appendLine("  udp:")
                appendLine("    hopInterval: ${c.hopIntervalSec.coerceAtLeast(5)}s")
            }
            appendLine("socks5:")
            appendLine("  listen: 127.0.0.1:$socksPort")
        }

        private fun buildV1(c: HysteriaConfig, socksPort: Int): String = JSONObject().apply {
            put("server", c.serverAddress())
            put("protocol", "udp")
            put("up_mbps", if (c.upMbps > 0) c.upMbps else 100)
            put("down_mbps", if (c.downMbps > 0) c.downMbps else 100)
            if (c.auth.isNotBlank()) put("auth_str", c.auth)
            if (c.obfsPassword.isNotBlank()) put("obfs", c.obfsPassword)
            if (c.sni.isNotBlank()) put("server_name", c.sni)
            if (c.alpn.isNotBlank()) put("alpn", c.alpn)
            put("insecure", c.insecure)
            put("socks5", JSONObject().put("listen", "127.0.0.1:$socksPort"))
        }.toString(2)
    }
}
