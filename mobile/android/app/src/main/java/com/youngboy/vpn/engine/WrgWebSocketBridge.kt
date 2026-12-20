package com.youngboy.vpn.engine

import android.util.Base64
import com.youngboy.vpn.model.WrgConfig
import java.io.BufferedInputStream
import java.io.EOFException
import java.io.InputStream
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.security.SecureRandom
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * Pont local UDP <-> WebSocket (/wg) pour Orange WRG (WireGuard over WebSocket).
 * Établit une connexion TCP protégée vers endpointHost:endpointPort, envoie
 * la requête HTTP/1.1 Upgrade: websocket avec Host: hostHeader et relaie
 * les datagrammes WireGuard en trames WebSocket binaires (RFC 6455).
 */
class WrgWebSocketBridge(
    private val protectSocket: (Socket) -> Boolean,
    private val onLog: (String) -> Unit
) {
    private val running = AtomicBoolean(false)
    private val wsLock = Any()
    private val rng = SecureRandom()

    private var tcpSocket: Socket? = null
    private var wsOut: OutputStream? = null
    private var localUdpSocket: DatagramSocket? = null
    @Volatile
    private var lastClientAddress: InetAddress? = null
    @Volatile
    private var lastClientPort: Int = -1

    var localUdpPort: Int = 51820
        private set

    fun startBridge(cfg: WrgConfig): Int {
        stop()
        running.set(true)

        val udp = DatagramSocket(0, InetAddress.getByName("127.0.0.1"))
        localUdpSocket = udp
        localUdpPort = udp.localPort

        val sock = Socket()
        protectSocket(sock)
        sock.tcpNoDelay = true
        sock.soTimeout = 8000
        sock.connect(InetSocketAddress(cfg.endpointHost, cfg.endpointPort.coerceIn(1, 65535)), 6000)
        tcpSocket = sock

        val inp = BufferedInputStream(sock.getInputStream())
        val out = sock.getOutputStream()
        wsOut = out

        val keyBytes = ByteArray(16).also { rng.nextBytes(it) }
        val wsKey = Base64.encodeToString(keyBytes, Base64.NO_WRAP)
        val path = cfg.wsPath.ifBlank { "/wg" }.let { if (it.startsWith("/")) it else "/$it" }
        val req = buildString {
            append("GET $path HTTP/1.1\r\n")
            append("Host: ${cfg.hostHeader.ifBlank { cfg.endpointHost }}\r\n")
            append("Upgrade: websocket\r\n")
            append("Connection: Upgrade\r\n")
            append("Sec-WebSocket-Key: $wsKey\r\n")
            append("Sec-WebSocket-Version: 13\r\n")
            append("User-Agent: YoungBoyVPN/2.0-Android\r\n\r\n")
        }
        out.write(req.toByteArray(Charsets.ISO_8859_1))
        out.flush()

        val responseHeaders = readHttpHeaderBlock(inp)
        val statusLine = responseHeaders.lineSequence().firstOrNull()?.trim().orEmpty()
        if (!statusLine.contains("101")) {
            stop()
            throw IllegalStateException("Handshake WRG WebSocket refusé : $statusLine")
        }
        sock.soTimeout = 0
        onLog("Upgrade WRG WebSocket 101 actif -> UDP 127.0.0.1:$localUdpPort")

        thread(isDaemon = true, name = "yb-wrg-udp-to-ws") {
            val buf = ByteArray(4096)
            val pkt = DatagramPacket(buf, buf.size)
            while (running.get()) {
                val ok = runCatching {
                    udp.receive(pkt)
                    lastClientAddress = pkt.address
                    lastClientPort = pkt.port
                    sendBinaryFrame(buf.copyOf(pkt.length))
                    true
                }.getOrDefault(false)
                if (!ok) break
            }
        }

        thread(isDaemon = true, name = "yb-wrg-ws-to-udp") {
            while (running.get()) {
                val payload = runCatching { readBinaryFrame(inp) }.getOrNull() ?: break
                val addr = lastClientAddress
                val port = lastClientPort
                if (addr != null && port > 0 && payload.isNotEmpty()) {
                    runCatching {
                        udp.send(DatagramPacket(payload, payload.size, addr, port))
                    }
                }
            }
            if (running.get()) stop()
        }

        return localUdpPort
    }

    private fun readHttpHeaderBlock(inp: InputStream): String {
        val sb = StringBuilder()
        var matched = 0
        while (sb.length < 8192) {
            val b = inp.read()
            if (b == -1) throw EOFException("Flux fermé avant réponse HTTP WRG.")
            val ch = b.toChar()
            sb.append(ch)
            matched = when {
                (matched == 0 || matched == 2) && ch == '\r' -> matched + 1
                (matched == 1 || matched == 3) && ch == '\n' -> matched + 1
                ch == '\r' -> 1
                else -> 0
            }
            if (matched == 4) break
        }
        return sb.toString()
    }

    private fun sendBinaryFrame(payload: ByteArray) {
        val out = wsOut ?: return
        val mask = ByteArray(4).also { rng.nextBytes(it) }
        val len = payload.size
        synchronized(wsLock) {
            out.write(0x82)
            when {
                len < 126 -> out.write(0x80 or len)
                len <= 0xFFFF -> {
                    out.write(0x80 or 126)
                    out.write((len ushr 8) and 0xFF)
                    out.write(len and 0xFF)
                }
                else -> throw IllegalArgumentException("Datagramme WRG trop grand: $len")
            }
            out.write(mask)
            val masked = ByteArray(len)
            for (i in 0 until len) {
                masked[i] = (payload[i].toInt() xor mask[i and 3].toInt()).toByte()
            }
            out.write(masked)
            out.flush()
        }
    }

    private fun readBinaryFrame(inp: InputStream): ByteArray? {
        while (running.get()) {
            val b0 = inp.read()
            if (b0 == -1) return null
            val b1 = inp.read()
            if (b1 == -1) return null
            val opcode = b0 and 0x0F
            val masked = (b1 and 0x80) != 0
            var len = (b1 and 0x7F).toLong()
            if (len == 126L) {
                val hi = inp.read()
                val lo = inp.read()
                if (hi == -1 || lo == -1) return null
                len = ((hi shl 8) or lo).toLong()
            } else if (len == 127L) {
                var acc = 0L
                repeat(8) {
                    val v = inp.read()
                    if (v == -1) return null
                    acc = (acc shl 8) or v.toLong()
                }
                len = acc
            }
            val mask = if (masked) ByteArray(4).also { readFully(inp, it) } else null
            val data = ByteArray(len.toInt().coerceAtMost(65536))
            readFully(inp, data)
            if (mask != null) {
                for (i in data.indices) {
                    data[i] = (data[i].toInt() xor mask[i and 3].toInt()).toByte()
                }
            }
            when (opcode) {
                0x8 -> return null // Close
                0x9 -> continue    // Ping
                0xA -> continue    // Pong
                else -> return data
            }
        }
        return null
    }

    private fun readFully(inp: InputStream, buf: ByteArray) {
        var offset = 0
        while (offset < buf.size) {
            val n = inp.read(buf, offset, buf.size - offset)
            if (n < 0) throw EOFException("Fin de flux WebSocket WRG")
            offset += n
        }
    }

    fun isConnected(): Boolean = running.get() && tcpSocket?.isConnected == true && tcpSocket?.isClosed == false

    fun stop() {
        running.set(false)
        runCatching { tcpSocket?.close() }
        tcpSocket = null
        wsOut = null
        runCatching { localUdpSocket?.close() }
        localUdpSocket = null
    }
}
