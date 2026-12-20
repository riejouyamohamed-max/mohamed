package com.youngboy.vpn.engine

import com.youngboy.vpn.model.VpnProfileConfig
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * Lanceur natif SlowDNS (libdnstt.so / dnstt-client).
 * Ouvre un relais TCP local sur 127.0.0.1:<localForwardPort> sur lequel SshPayloadClient vient se connecter.
 */
class SlowDnsEngine(
    private val nativeLibDir: String,
    private val onLog: (String) -> Unit
) {
    private var process: Process? = null
    private val active = AtomicBoolean(false)

    @Volatile
    var localForwardPort: Int = 0
        private set

    fun isRunning(): Boolean = active.get() && (process?.isAlive == true)

    fun start(profile: VpnProfileConfig, dnsResolver: String = "1.1.1.1:53", timeoutMs: Long = 7_000L): Int {
        stop()
        val bin = File(nativeLibDir, "libdnstt.so")
        require(bin.exists()) { "Binaire SlowDNS natif (libdnstt.so) introuvable." }
        require(profile.slowDnsNs.isNotBlank() && profile.slowDnsKey.isNotBlank()) {
            "Paramètres SlowDNS incomplets (DNSTTNS / DNSTTKey requis)."
        }

        // Allocate an unused ephemeral local port
        val freePort = ServerSocket(0).use { it.localPort }
        localForwardPort = freePort
        active.set(true)

        val pb = ProcessBuilder(
            bin.absolutePath,
            "-udp", dnsResolver,
            "-pubkey", profile.slowDnsKey.trim(),
            profile.slowDnsNs.trim(),
            "127.0.0.1:$freePort"
        )
        pb.redirectErrorStream(true)
        onLog("SlowDNS dnstt -> ${profile.slowDnsNs} via $dnsResolver (relais 127.0.0.1:$freePort)")
        val proc = pb.start()
        process = proc

        thread(isDaemon = true, name = "yb-dnstt-log") {
            runCatching {
                BufferedReader(InputStreamReader(proc.inputStream)).useLines { lines ->
                    lines.forEach { line ->
                        if (line.isNotBlank()) onLog("dnstt: $line")
                    }
                }
            }
        }

        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline && proc.isAlive) {
            val open = runCatching {
                Socket().use { s ->
                    s.connect(InetSocketAddress("127.0.0.1", freePort), 400)
                }
                true
            }.getOrDefault(false)
            if (open) {
                onLog("Relais SlowDNS prêt sur 127.0.0.1:$freePort")
                return freePort
            }
            Thread.sleep(200)
        }

        stop()
        throw IllegalStateException("SlowDNS dnstt n'a pas ouvert le relais 127.0.0.1:$freePort dans le délai imparti.")
    }

    fun stop() {
        active.set(false)
        runCatching { process?.destroy() }
        process = null
        localForwardPort = 0
    }
}
