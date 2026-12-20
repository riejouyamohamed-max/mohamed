package com.youngboy.vpn.engine

import com.youngboy.vpn.model.CatalogPayloadResolver
import com.youngboy.vpn.model.SpeedBoostConfig
import com.youngboy.vpn.model.VpnProfileConfig
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.SequenceInputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager
import kotlin.concurrent.thread

data class HandshakeFrameResult(
    val statuses: List<String>,
    val leftover: ByteArray
)

/**
 * Analyseur HTTP multi-étapes pour payloads split (ex: GET m.batch.com -> 301, X -> 403, GET Upgrade: websocket -> 101).
 * Avance proprement après le corps Content-Length ou chunked des réponses intermédiaires jusqu'à obtenir 101, 200 ou SSH-.
 */
object HttpSplitResponseFramer {

    fun consumeUntilTunnelReady(
        sockIn: InputStream,
        onStatus: ((String) -> Unit)? = null
    ): HandshakeFrameResult {
        val acc = ByteArrayOutputStream()
        val tmp = ByteArray(2048)
        val statuses = mutableListOf<String>()
        var buffer = ByteArray(0)

        while (true) {
            // Inspect buffered bytes first before reading more
            while (buffer.isNotEmpty()) {
                val latin = String(buffer, StandardCharsets.ISO_8859_1)
                if (latin.startsWith("SSH-")) {
                    val banner = latin.lineSequence().firstOrNull().orEmpty().trim()
                    statuses.add(banner)
                    onStatus?.invoke(banner)
                    return HandshakeFrameResult(statuses, buffer)
                }

                val sepIdx = findHeaderEnd(buffer)
                if (sepIdx < 0) break

                val headerText = String(buffer, 0, sepIdx, StandardCharsets.ISO_8859_1)
                val lines = headerText.split("\r\n")
                val statusLine = lines.firstOrNull().orEmpty().trim()
                statuses.add(statusLine)
                onStatus?.invoke(statusLine)

                val bodyStart = sepIdx + 4
                val isTunnelReady = Regex("^HTTP/1\\.[01]\\s+(101|200)\\b", RegexOption.IGNORE_CASE)
                    .containsMatchIn(statusLine)
                if (isTunnelReady) {
                    val leftover = if (bodyStart < buffer.size) {
                        buffer.copyOfRange(bodyStart, buffer.size)
                    } else {
                        ByteArray(0)
                    }
                    return HandshakeFrameResult(statuses, leftover)
                }

                val isChunked = lines.drop(1).any {
                    it.startsWith("Transfer-Encoding:", ignoreCase = true) &&
                        it.contains("chunked", ignoreCase = true)
                }
                val contentLength = lines.drop(1)
                    .firstOrNull { it.startsWith("Content-Length:", ignoreCase = true) }
                    ?.substringAfter(':')
                    ?.trim()
                    ?.toIntOrNull()
                    ?.coerceAtLeast(0)

                if (isChunked) {
                    val bodyBytes = buffer.copyOfRange(bodyStart, buffer.size)
                    val chunkEnd = findChunkedEnd(bodyBytes)
                    if (chunkEnd < 0) {
                        break // need more bytes
                    }
                    buffer = bodyBytes.copyOfRange(chunkEnd, bodyBytes.size)
                    continue
                }

                if (contentLength != null) {
                    val frameEnd = bodyStart + contentLength
                    if (buffer.size < frameEnd) {
                        break // need more bytes for intermediate body
                    }
                    buffer = buffer.copyOfRange(frameEnd, buffer.size)
                    continue
                }

                // Intermediate response without Content-Length (e.g., 204/304 or next header right after)
                buffer = buffer.copyOfRange(bodyStart, buffer.size)
            }

            if (buffer.size > 65_536) {
                throw IllegalStateException("Réponse HTTP split trop volumineuse sans confirmation 101/200 (${statuses.joinToString(" -> ")})")
            }

            val n = sockIn.read(tmp)
            if (n <= 0) {
                val summary = if (statuses.isEmpty()) "flux fermé sans réponse" else statuses.joinToString(" -> ")
                throw IllegalStateException("Tunnel HTTP refusé ($summary)")
            }
            acc.reset()
            acc.write(buffer)
            acc.write(tmp, 0, n)
            buffer = acc.toByteArray()
        }
    }

    private fun findHeaderEnd(bytes: ByteArray): Int {
        for (i in 0..bytes.size - 4) {
            if (bytes[i] == '\r'.code.toByte() &&
                bytes[i + 1] == '\n'.code.toByte() &&
                bytes[i + 2] == '\r'.code.toByte() &&
                bytes[i + 3] == '\n'.code.toByte()
            ) {
                return i
            }
        }
        return -1
    }

    private fun findChunkedEnd(bytes: ByteArray): Int {
        var pos = 0
        while (pos < bytes.size) {
            var lineEnd = -1
            for (i in pos..bytes.size - 2) {
                if (bytes[i] == '\r'.code.toByte() && bytes[i + 1] == '\n'.code.toByte()) {
                    lineEnd = i
                    break
                }
            }
            if (lineEnd < 0) return -1
            val sizeHex = String(bytes, pos, lineEnd - pos, StandardCharsets.ISO_8859_1)
                .substringBefore(';')
                .trim()
            val chunkSize = sizeHex.toIntOrNull(16) ?: return -1
            pos = lineEnd + 2
            if (chunkSize == 0) {
                if (pos + 2 <= bytes.size &&
                    bytes[pos] == '\r'.code.toByte() &&
                    bytes[pos + 1] == '\n'.code.toByte()
                ) {
                    return pos + 2
                }
                return -1
            }
            if (pos + chunkSize + 2 > bytes.size) return -1
            pos += chunkSize + 2
        }
        return -1
    }
}

object HttpSplitBridge {

    fun openTunneledSocket(
        connectHost: String,
        connectPort: Int,
        targetHostHeader: String,
        payloadTemplate: String,
        useTls: Boolean,
        sni: String,
        boost: SpeedBoostConfig,
        timeoutMs: Int,
        protectSocket: (Socket) -> Boolean,
        onLog: ((String) -> Unit)? = null
    ): Pair<Socket, InputStream> {
        val rawSock = Socket()
        protectSocket(rawSock)
        rawSock.tcpNoDelay = boost.tcpNoDelay
        rawSock.keepAlive = true
        rawSock.soTimeout = timeoutMs
        runCatching {
            if (boost.enabled) {
                rawSock.receiveBufferSize = boost.recvBufferBytes
                rawSock.sendBufferSize = boost.sendBufferBytes
            }
        }
        onLog?.invoke("TCP connect -> $connectHost:$connectPort")
        rawSock.connect(InetSocketAddress(connectHost, connectPort), timeoutMs)

        val sock: Socket = if (useTls) {
            val sslCtx = permissiveSslContext()
            val sslSock = sslCtx.socketFactory.createSocket(rawSock, connectHost, connectPort, true) as SSLSocket
            val effectiveSni = sni.ifBlank { connectHost }
            runCatching {
                val params = sslSock.sslParameters
                params.serverNames = listOf(javax.net.ssl.SNIHostName(effectiveSni))
                sslSock.sslParameters = params
            }
            onLog?.invoke("TLS SNI -> $effectiveSni")
            sslSock.startHandshake()
            sslSock
        } else {
            rawSock
        }

        val rawTemplate = payloadTemplate.trim()
        if (rawTemplate.isEmpty()) {
            sock.soTimeout = 0
            return sock to sock.getInputStream()
        }

        val effectiveHeaderHost = targetHostHeader.ifBlank { connectHost }
        val finalPayload = CatalogPayloadResolver.renderPayload(
            rawPayload = rawTemplate,
            hostHeader = effectiveHeaderHost,
            port = connectPort
        )
        onLog?.invoke("Envoi payload HTTP split (Host=$effectiveHeaderHost)")
        val out = sock.getOutputStream()
        out.write(finalPayload.toByteArray(StandardCharsets.UTF_8))
        out.flush()

        val sockIn = sock.getInputStream()
        val result = HttpSplitResponseFramer.consumeUntilTunnelReady(sockIn) { st ->
            onLog?.invoke("Réponse proxy: $st")
        }

        val wrappedIn = if (result.leftover.isNotEmpty()) {
            SequenceInputStream(ByteArrayInputStream(result.leftover), sockIn)
        } else {
            sockIn
        }
        sock.soTimeout = 0
        return sock to wrappedIn
    }

    private fun permissiveSslContext(): SSLContext {
        val trustAll = arrayOf<TrustManager>(object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {}
            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {}
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        })
        return SSLContext.getInstance("TLS").apply {
            init(null, trustAll, SecureRandom())
        }
    }
}

/**
 * Pont TCP local (127.0.0.1:<port>) pour OpenVPN via proxy HTTP Split / CloudFront WebSocket
 * (ex: 🇨🇲Cameroon Orange Illimité via www.peddygist.com:80 -> d2ov80iiyt9qw4.cloudfront.net -> 101 PrinceDev)
 * et génération du profil .ovpn patché (`remote 127.0.0.1 <port>`).
 */
class OpenVpnBridgeClient(
    private val protectSocket: (Socket) -> Boolean,
    private val onLog: (String) -> Unit
) {
    private var serverSocket: ServerSocket? = null
    private val active = AtomicBoolean(false)
    private val preOpenedLock = Any()
    private var preOpenedPair: Pair<Socket, InputStream>? = null

    @Volatile
    var localBridgePort: Int = 0
        private set

    fun startBridge(profile: VpnProfileConfig): String {
        stop()
        val srv = ServerSocket()
        srv.reuseAddress = true
        srv.bind(InetSocketAddress("127.0.0.1", 0))
        localBridgePort = srv.localPort
        serverSocket = srv
        active.set(true)

        val connectHost = profile.proxyHost.ifBlank { profile.sshhost }
        val connectPort = if (profile.proxyHost.isNotBlank()) profile.proxyPort else profile.port
        val targetDist = profile.distribution.ifBlank { profile.sshhost }

        // Open and verify live CloudFront/Split tunnel upfront and reuse it for the first OpenVPN socket
        val initialPair = HttpSplitBridge.openTunneledSocket(
            connectHost = connectHost,
            connectPort = connectPort,
            targetHostHeader = targetDist,
            payloadTemplate = profile.payload,
            useTls = profile.useTls,
            sni = profile.sni,
            boost = profile.boost,
            timeoutMs = 10_000,
            protectSocket = protectSocket,
            onLog = onLog
        )
        synchronized(preOpenedLock) {
            preOpenedPair = initialPair
        }
        onLog("Pont local OpenVPN prêt sur 127.0.0.1:$localBridgePort -> $connectHost:$connectPort ($targetDist)")

        thread(isDaemon = true, name = "yb-ovpn-bridge") {
            while (active.get() && !srv.isClosed) {
                val client = runCatching { srv.accept() }.getOrNull() ?: break
                thread(isDaemon = true, name = "yb-ovpn-pipe") {
                    pipeClient(client, profile, connectHost, connectPort, targetDist)
                }
            }
        }

        return CatalogPayloadResolver.patchOvpnProfile(
            rawCertificate = profile.ovpnCertificate,
            localBridgeHost = "127.0.0.1",
            localBridgePort = localBridgePort
        )
    }

    private fun pipeClient(
        localSock: Socket,
        profile: VpnProfileConfig,
        connectHost: String,
        connectPort: Int,
        targetDist: String
    ) {
        var remoteSock: Socket? = null
        try {
            val reused = synchronized(preOpenedLock) {
                val p = preOpenedPair
                preOpenedPair = null
                p
            }
            val (rs, rIn) = if (reused != null && !reused.first.isClosed && reused.first.isConnected) {
                reused
            } else {
                reused?.let { runCatching { it.first.close() } }
                HttpSplitBridge.openTunneledSocket(
                    connectHost = connectHost,
                    connectPort = connectPort,
                    targetHostHeader = targetDist,
                    payloadTemplate = profile.payload,
                    useTls = profile.useTls,
                    sni = profile.sni,
                    boost = profile.boost,
                    timeoutMs = 10_000,
                    protectSocket = protectSocket,
                    onLog = onLog
                )
            }
            remoteSock = rs
            val rOut = rs.getOutputStream()
            val lIn = localSock.getInputStream()
            val lOut = localSock.getOutputStream()

            val tUp = thread(isDaemon = true) {
                val buf = ByteArray(16_384)
                runCatching {
                    while (active.get() && !localSock.isClosed && !rs.isClosed) {
                        val n = lIn.read(buf)
                        if (n <= 0) break
                        rOut.write(buf, 0, n)
                        rOut.flush()
                    }
                }
                runCatching { rOut.close() }
            }

            val bufDown = ByteArray(16_384)
            runCatching {
                while (active.get() && !localSock.isClosed && !rs.isClosed) {
                    val n = rIn.read(bufDown)
                    if (n <= 0) break
                    lOut.write(bufDown, 0, n)
                    lOut.flush()
                }
            }
            runCatching { tUp.join(300) }
        } catch (err: Throwable) {
            onLog("Erreur pont OpenVPN: ${err.message}")
        } finally {
            runCatching { localSock.close() }
            runCatching { remoteSock?.close() }
        }
    }

    fun stop() {
        active.set(false)
        synchronized(preOpenedLock) {
            preOpenedPair?.let { runCatching { it.first.close() } }
            preOpenedPair = null
        }
        runCatching { serverSocket?.close() }
        serverSocket = null
        localBridgePort = 0
    }
}
