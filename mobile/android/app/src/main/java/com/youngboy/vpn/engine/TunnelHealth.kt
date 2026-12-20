package com.youngboy.vpn.engine

import java.io.InputStream
import java.net.InetSocketAddress
import java.net.Socket
import kotlin.concurrent.thread

/**
 * Test de bout en bout du tunnel : on ouvre une vraie connexion SOCKS5 (CONNECT) vers Internet à travers
 * le proxy local (pont SSH ou client Hysteria). Si ça répond, le trafic passe réellement ; sinon le tunnel
 * est mort, même si la session SSH / le client UDP « semble » encore vivant.
 */
object TunnelHealth {

    private class Target(val host: String, val port: Int)

    private val targets = listOf(
        Target("1.1.1.1", 443),
        Target("connectivitycheck.gstatic.com", 80),
        Target("8.8.8.8", 443)
    )

    /** Latence en ms du premier test réussi, ou null si aucun ne passe. */
    fun probeAny(socksPort: Int, timeoutMs: Int = 5000): Long? {
        for (t in targets) {
            val ms = probeViaSocks(socksPort, t.host, t.port, timeoutMs)
            if (ms != null) return ms
        }
        return null
    }

    fun probeViaSocks(socksPort: Int, host: String, port: Int, timeoutMs: Int): Long? {
        val t0 = System.currentTimeMillis()
        val s = Socket()
        try {
            s.tcpNoDelay = true
            s.soTimeout = timeoutMs
            s.connect(InetSocketAddress("127.0.0.1", socksPort), 2000)
            val out = s.getOutputStream()
            val inp = s.getInputStream()

            out.write(byteArrayOf(5, 1, 0))
            out.flush()
            val greet = ByteArray(2)
            if (!readFully(inp, greet) || greet[0].toInt() != 5 || greet[1].toInt() != 0) return null

            val req = java.io.ByteArrayOutputStream()
            req.write(byteArrayOf(5, 1, 0))
            val isIpv4 = Regex("^\\d{1,3}(\\.\\d{1,3}){3}$").matches(host)
            if (isIpv4) {
                req.write(1)
                host.split('.').forEach { req.write(it.toInt() and 0xFF) }
            } else {
                val nameBytes = host.toByteArray(Charsets.US_ASCII)
                req.write(3)
                req.write(nameBytes.size)
                req.write(nameBytes)
            }
            req.write((port ushr 8) and 0xFF)
            req.write(port and 0xFF)
            out.write(req.toByteArray())
            out.flush()

            val head = ByteArray(4)
            if (!readFully(inp, head)) return null
            if (head[0].toInt() != 5 || head[1].toInt() != 0) return null
            return (System.currentTimeMillis() - t0).coerceAtLeast(1L)
        } catch (_: Throwable) {
            return null
        } finally {
            runCatching { s.close() }
        }
    }

    private fun readFully(input: InputStream, dest: ByteArray): Boolean {
        var off = 0
        while (off < dest.size) {
            val n = input.read(dest, off, dest.size - off)
            if (n < 0) return false
            off += n
        }
        return true
    }
}

/**
 * Surveillant indépendant : tourne dans son propre thread (jamais dans la boucle de stats) et expose
 * l'état de santé du tunnel. [failStreak] = nombre de tests consécutifs échoués, [everOk] = au moins un succès.
 */
class TunnelWatchdog(private val socksPort: Int) {
    @Volatile
    var failStreak: Int = 0
        private set

    @Volatile
    var everOk: Boolean = false
        private set

    @Volatile
    var lastLatencyMs: Long? = null
        private set

    @Volatile
    private var stopped = false

    fun start(alive: () -> Boolean) {
        thread(isDaemon = true, name = "yb-watchdog") {
            sleepSteps(2000, alive)
            while (!stopped && alive()) {
                val ms = runCatching { TunnelHealth.probeAny(socksPort) }.getOrNull()
                if (ms != null) {
                    if (!everOk) TunnelLog.i("Tunnel vérifié : Internet joignable à travers le serveur ($ms ms)")
                    else if (failStreak > 0) TunnelLog.i("Tunnel de nouveau opérationnel ($ms ms)")
                    everOk = true
                    failStreak = 0
                    lastLatencyMs = ms
                } else {
                    failStreak += 1
                    TunnelLog.w("Test Internet à travers le tunnel : échec #$failStreak")
                }
                sleepSteps(if (failStreak > 0 || !everOk) 4000 else 20000, alive)
            }
        }
    }

    fun stop() {
        stopped = true
    }

    private fun sleepSteps(totalMs: Long, alive: () -> Boolean) {
        var t = 0L
        while (t < totalMs && !stopped && alive()) {
            try {
                Thread.sleep(250)
            } catch (_: InterruptedException) {
                return
            }
            t += 250
        }
    }
}
