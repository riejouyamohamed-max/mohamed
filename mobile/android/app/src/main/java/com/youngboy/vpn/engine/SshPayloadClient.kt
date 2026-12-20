package com.youngboy.vpn.engine

import com.jcraft.jsch.ChannelDirectTCPIP
import com.jcraft.jsch.JSch
import com.jcraft.jsch.Session
import com.jcraft.jsch.SocketFactory
import com.youngboy.vpn.model.SpeedBoostConfig
import com.youngboy.vpn.model.VpnProfileConfig
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread

/**
 * Moteur natif SSH-Payload Android utilisant JSch + HttpSplitBridge.
 * - Prend en charge les payloads multi-étapes (301/403 intermédiaires -> 101/200/SSH-).
 * - Prend en charge TLS/SNI (Modes 3, 5, 6) et la rotation multi-hôtes (`;`).
 * - Protège le socket raw contre les boucles TUN via protectSocket(socket).
 * - Expose un proxy SOCKS5 local (127.0.0.1:localSocksPort) routant le trafic via ChannelDirectTCPIP.
 */
class SshPayloadClient(
    private val protectSocket: (Socket) -> Boolean,
    private val onLog: ((String) -> Unit)? = null
) {
    private val jsch = JSch()
    private var session: Session? = null
    private var socksServer: ServerSocket? = null
    private val active = AtomicBoolean(false)

    val rxBytes = AtomicLong(0L)
    val txBytes = AtomicLong(0L)

    @Volatile
    var lastPingMs: Long? = null
        private set

    fun isConnected(): Boolean = active.get() && (session?.isConnected == true)

    fun connect(
        profile: VpnProfileConfig,
        overrideHost: String? = null,
        localSocksPort: Int = 10808,
        timeoutMs: Int = 10_000
    ) {
        disconnect()
        val connectHost = (overrideHost ?: profile.proxyHost.ifBlank { profile.sshhost })
            .trim()
            .split(';')
            .firstOrNull { it.isNotBlank() }
            ?: profile.sshhost
        val connectPort = if (profile.proxyHost.isNotBlank()) profile.proxyPort else profile.port
        val targetHostHeader = profile.distribution.ifBlank { profile.sshhost }
        val boost: SpeedBoostConfig = profile.boost
        val tStart = System.currentTimeMillis()

        onLog?.invoke("Connexion SSH vers $connectHost:$connectPort (Host=$targetHostHeader)")
        val sshSession = jsch.getSession(profile.sshuser, connectHost, connectPort)
        sshSession.setPassword(profile.sshpass)
        sshSession.setConfig("StrictHostKeyChecking", "no")
        sshSession.setConfig("PreferredAuthentications", "password,keyboard-interactive")
        sshSession.setConfig("Compression", "no")
        sshSession.serverAliveInterval = boost.keepAliveIntervalSec * 1000
        sshSession.serverAliveCountMax = boost.keepAliveMaxMissed
        sshSession.timeout = timeoutMs

        sshSession.setSocketFactory(
            PayloadSocketFactory(
                targetHostHeader = targetHostHeader,
                payloadTemplate = profile.payload,
                useTls = profile.useTls,
                sni = profile.sni,
                boost = boost,
                timeoutMs = timeoutMs,
                protectSocket = protectSocket,
                onLog = onLog
            )
        )

        sshSession.connect(timeoutMs)
        lastPingMs = (System.currentTimeMillis() - tStart).coerceAtLeast(1L)
        session = sshSession
        active.set(true)
        onLog?.invoke("Session SSH authentifiée en ${lastPingMs} ms")
        startLocalSocks5Bridge(localSocksPort)
    }

    fun openDirectTcp(remoteHost: String, remotePort: Int): ChannelDirectTCPIP {
        val s = session ?: throw IllegalStateException("Session SSH non active")
        if (!s.isConnected) throw IllegalStateException("Tunnel SSH déconnecté")
        val ch = s.openChannel("direct-tcpip") as ChannelDirectTCPIP
        ch.setHost(remoteHost)
        ch.setPort(remotePort)
        ch.connect(8_000)
        return ch
    }

    fun sendKeepAliveProbe(): Long? {
        val s = session ?: return null
        if (!s.isConnected) return null
        val t0 = System.currentTimeMillis()
        return try {
            s.sendKeepAliveMsg()
            val dt = (System.currentTimeMillis() - t0).coerceAtLeast(1L)
            lastPingMs = dt
            dt
        } catch (_: Throwable) {
            null
        }
    }

    fun disconnect() {
        active.set(false)
        runCatching { socksServer?.close() }
        socksServer = null
        runCatching { session?.disconnect() }
        session = null
    }

    private fun startLocalSocks5Bridge(port: Int) {
        val srv = ServerSocket()
        srv.reuseAddress = true
        srv.bind(InetSocketAddress("127.0.0.1", port))
        socksServer = srv

        thread(isDaemon = true, name = "yb-socks5-accept") {
            while (active.get() && !srv.isClosed) {
                val client = runCatching { srv.accept() }.getOrNull() ?: break
                thread(isDaemon = true, name = "yb-socks5-conn") {
                    handleSocks5Client(client)
                }
            }
        }
    }

    private fun handleSocks5Client(client: Socket) {
        client.use { sock ->
            sock.tcpNoDelay = true
            val input = sock.getInputStream()
            val output = sock.getOutputStream()

            val ver = input.read()
            val nMethods = input.read()
            if (ver != 0x05 || nMethods <= 0) return
            val methods = ByteArray(nMethods)
            if (readFully(input, methods) < nMethods) return
            output.write(byteArrayOf(0x05, 0x00))
            output.flush()

            val reqHead = ByteArray(4)
            if (readFully(input, reqHead) < 4) return
            if (reqHead[1].toInt() != 0x01) {
                output.write(byteArrayOf(0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
                return
            }

            val atyp = reqHead[3].toInt() and 0xFF
            val destHost: String = when (atyp) {
                0x01 -> {
                    val ip = ByteArray(4)
                    if (readFully(input, ip) < 4) return
                    InetAddress.getByAddress(ip).hostAddress ?: return
                }
                0x03 -> {
                    val len = input.read()
                    if (len <= 0) return
                    val dom = ByteArray(len)
                    if (readFully(input, dom) < len) return
                    String(dom, StandardCharsets.UTF_8)
                }
                0x04 -> {
                    val ip6 = ByteArray(16)
                    if (readFully(input, ip6) < 16) return
                    InetAddress.getByAddress(ip6).hostAddress ?: return
                }
                else -> return
            }

            val portBuf = ByteArray(2)
            if (readFully(input, portBuf) < 2) return
            val destPort = ((portBuf[0].toInt() and 0xFF) shl 8) or (portBuf[1].toInt() and 0xFF)

            val channel = try {
                openDirectTcp(destHost, destPort)
            } catch (_: Throwable) {
                output.write(byteArrayOf(0x05, 0x04, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
                output.flush()
                return
            }

            output.write(byteArrayOf(0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0))
            output.flush()

            val chIn = channel.inputStream
            val chOut = channel.outputStream

            val tUp = thread(isDaemon = true) {
                val buf = ByteArray(32_768)
                runCatching {
                    while (active.get() && !sock.isClosed && !channel.isClosed) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        chOut.write(buf, 0, n)
                        chOut.flush()
                        txBytes.addAndGet(n.toLong())
                    }
                }
                runCatching { chOut.close() }
            }

            val bufDown = ByteArray(32_768)
            runCatching {
                while (active.get() && !sock.isClosed && !channel.isClosed) {
                    val n = chIn.read(bufDown)
                    if (n <= 0) break
                    output.write(bufDown, 0, n)
                    output.flush()
                    rxBytes.addAndGet(n.toLong())
                }
            }
            runCatching { channel.disconnect() }
            runCatching { tUp.join(300) }
        }
    }

    private fun readFully(input: InputStream, dest: ByteArray): Int {
        var total = 0
        while (total < dest.size) {
            val n = input.read(dest, total, dest.size - total)
            if (n < 0) break
            total += n
        }
        return total
    }

    private class PayloadSocketFactory(
        private val targetHostHeader: String,
        private val payloadTemplate: String,
        private val useTls: Boolean,
        private val sni: String,
        private val boost: SpeedBoostConfig,
        private val timeoutMs: Int,
        private val protectSocket: (Socket) -> Boolean,
        private val onLog: ((String) -> Unit)?
    ) : SocketFactory {

        private var bufferedInput: InputStream? = null

        override fun createSocket(host: String, port: Int): Socket {
            val (sock, wrappedIn) = HttpSplitBridge.openTunneledSocket(
                connectHost = host,
                connectPort = port,
                targetHostHeader = targetHostHeader,
                payloadTemplate = payloadTemplate,
                useTls = useTls,
                sni = sni,
                boost = boost,
                timeoutMs = timeoutMs,
                protectSocket = protectSocket,
                onLog = onLog
            )
            bufferedInput = wrappedIn
            return sock
        }

        override fun getInputStream(socket: Socket): InputStream =
            bufferedInput ?: socket.getInputStream()

        override fun getOutputStream(socket: Socket): OutputStream =
            socket.getOutputStream()
    }
}
