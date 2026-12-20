package com.youngboy.vpn.engine

import android.net.LocalServerSocket
import android.net.LocalSocket
import android.net.LocalSocketAddress
import android.os.ParcelFileDescriptor
import com.youngboy.vpn.model.CatalogPayloadResolver
import com.youngboy.vpn.model.VpnProfileConfig
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread

object OpenVpnConfigPatcher {

    fun netmaskToPrefixLength(netmaskOrPeer: String): Int {
        val parts = netmaskOrPeer.trim().split('.')
        if (parts.size != 4) return 32
        val nums = parts.map { it.toIntOrNull() ?: return 32 }
        // If it looks like a real subnet mask (starts with 255), count bits; otherwise net30 peer -> /32
        if (nums[0] != 255) return 32
        var mask = 0
        for (n in nums) {
            mask = (mask shl 8) or (n and 0xFF)
        }
        return Integer.bitCount(mask).coerceIn(8, 32)
    }

    fun prepareConfig(
        rawOvpn: String,
        localBridgePort: Int,
        authFilePath: String?,
        hasCredentials: Boolean
    ): String {
        val base = CatalogPayloadResolver.patchOvpnProfile(
            rawCertificate = rawOvpn,
            localBridgeHost = "127.0.0.1",
            localBridgePort = localBridgePort
        )
        val outLines = mutableListOf<String>()
        var hasDataCiphers = false
        var hasTlsCipher = false
        var hasNobind = false

        for (rawLine in base.lines()) {
            val t = rawLine.trim()
            if (t.isEmpty()) continue
            when {
                t.startsWith("port ", ignoreCase = true) -> {
                    // Remote port is already placed on "remote 127.0.0.1 <port>"; omit "port" so OpenVPN won't bind a local port
                }
                t.equals("proto tcp", ignoreCase = true) -> {
                    outLines.add("proto tcp-client")
                }
                t.equals("nobind", ignoreCase = true) -> {
                    hasNobind = true
                    outLines.add(rawLine)
                }
                t.startsWith("tls-cipher", ignoreCase = true) -> {
                    hasTlsCipher = true
                    outLines.add(rawLine)
                }
                t.equals("auth-user-pass", ignoreCase = true) && hasCredentials && !authFilePath.isNullOrBlank() -> {
                    outLines.add("auth-user-pass $authFilePath")
                }
                t.startsWith("data-ciphers", ignoreCase = true) -> {
                    hasDataCiphers = true
                    outLines.add(rawLine)
                }
                t.equals("redirect-gateway def1", ignoreCase = true) ||
                    t.startsWith("ifconfig-noexec", ignoreCase = true) ||
                    t.startsWith("route-noexec", ignoreCase = true) -> {
                    // Handled explicitly below for Android VpnService
                    outLines.add(rawLine)
                }
                else -> outLines.add(rawLine)
            }
        }

        if (!hasNobind) {
            outLines.add("nobind")
        }
        if (!hasTlsCipher) {
            outLines.add("tls-cipher DEFAULT:@SECLEVEL=0")
        }
        if (!hasDataCiphers) {
            outLines.add("data-ciphers AES-256-GCM:AES-128-GCM:CHACHA20-POLY1305:none")
            outLines.add("data-ciphers-fallback none")
        }
        outLines.add("auth-nocache")
        outLines.add("ifconfig-noexec")
        outLines.add("route-noexec")
        outLines.add("persist-tun")
        return outLines.joinToString("\n") + "\n"
    }
}

/**
 * Moteur natif OpenVPN (libovpnexec.so) utilisant le pont CloudFront/HTTP-Split et la remise de TUN FD via SCM_RIGHTS.
 */
class OpenVpnEngine(
    private val filesDir: File,
    private val nativeLibDir: String,
    private val onLog: (String) -> Unit,
    private val onEstablishTun: (localIp: String, prefixLen: Int, mtu: Int) -> ParcelFileDescriptor,
    private val onConnected: (localIp: String) -> Unit
) {
    private val active = AtomicBoolean(false)
    private var process: Process? = null
    private var ctlServer: LocalServerSocket? = null

    fun isRunning(): Boolean = active.get() && (process?.isAlive == true)

    fun start(profile: VpnProfileConfig, localBridgePort: Int, timeoutMs: Long = 25_000L) {
        stop()
        val bin = File(nativeLibDir, "libovpnexec.so")
        require(bin.exists()) { "Binaire OpenVPN natif (libovpnexec.so) introuvable." }
        require(NativeFdBridge.isAvailable()) { "Bibliothèque JNI libybfdpass.so introuvable." }
        require(profile.ovpnCertificate.isNotBlank()) { "Certificat .ovpn manquant pour ce serveur." }

        val workDir = File(filesDir, "ovpn_run").apply { mkdirs() }
        val authFile = File(workDir, "auth.txt")
        val hasCreds = profile.sshuser.isNotBlank()
        if (hasCreds) {
            authFile.writeText("${profile.sshuser}\n${profile.sshpass}\n")
        }

        val ovpnConfig = OpenVpnConfigPatcher.prepareConfig(
            rawOvpn = profile.ovpnCertificate,
            localBridgePort = localBridgePort,
            authFilePath = authFile.absolutePath,
            hasCredentials = hasCreds
        )
        val ovpnFile = File(workDir, "client.ovpn").apply { writeText(ovpnConfig) }

        val sockFile = File(workDir, "ovpn_ctl.sock")
        if (sockFile.exists()) sockFile.delete()

        // Bind a filesystem Unix socket via LocalSocket bound to path
        val serverBindSock = LocalSocket(LocalSocket.SOCKET_STREAM)
        serverBindSock.bind(LocalSocketAddress(sockFile.absolutePath, LocalSocketAddress.Namespace.FILESYSTEM))
        val srv = LocalServerSocket(serverBindSock.fileDescriptor)
        ctlServer = srv

        val connectedLatch = CountDownLatch(1)
        val failureReason = AtomicReference<String?>(null)
        active.set(true)

        thread(isDaemon = true, name = "yb-ovpn-ctl") {
            while (active.get()) {
                val client = runCatching { srv.accept() }.getOrNull() ?: break
                try {
                    val reader = BufferedReader(InputStreamReader(client.inputStream))
                    val line = reader.readLine().orEmpty().trim()
                    if (line.startsWith("OPENTUN ")) {
                        val parts = line.split(Regex("\\s+"))
                        val localIp = parts.getOrNull(1)?.ifBlank { "10.8.0.2" } ?: "10.8.0.2"
                        val maskOrPeer = parts.getOrNull(2).orEmpty()
                        val mtu = parts.getOrNull(3)?.toIntOrNull()?.coerceIn(1200, 1500) ?: 1400
                        val prefix = OpenVpnConfigPatcher.netmaskToPrefixLength(maskOrPeer)
                        onLog("OpenVPN demande TUN -> $localIp/$prefix (MTU $mtu)")
                        val tunPfd = onEstablishTun(localIp, prefix, mtu)
                        val sockPfd = ParcelFileDescriptor.dup(client.fileDescriptor)
                        val rc = sockPfd.use { NativeFdBridge.sendFd(it.fd, tunPfd.fd) }
                        if (rc != 0) {
                            val err = "Échec envoi tun-fd vers OpenVPN (errno=$rc)"
                            failureReason.compareAndSet(null, err)
                            onLog("ERR: $err")
                        } else {
                            onLog("tun-fd transmis au noyau OpenVPN avec succès")
                            onConnected(localIp)
                            connectedLatch.countDown()
                        }
                    }
                } catch (err: Throwable) {
                    val msg = err.message ?: "Erreur contrôle TUN OpenVPN"
                    failureReason.compareAndSet(null, msg)
                    onLog("ERR contrôle OpenVPN: $msg")
                    connectedLatch.countDown()
                } finally {
                    runCatching { client.close() }
                }
            }
        }

        val pb = ProcessBuilder(bin.absolutePath, "--config", ovpnFile.absolutePath)
        pb.redirectErrorStream(true)
        pb.environment()["YBVPN_CTL_SOCK"] = sockFile.absolutePath
        onLog("Lancement OpenVPN natif -> 127.0.0.1:$localBridgePort")
        val proc = pb.start()
        process = proc

        val recentLines = ArrayDeque<String>()
        thread(isDaemon = true, name = "yb-ovpn-log") {
            runCatching {
                BufferedReader(InputStreamReader(proc.inputStream)).useLines { lines ->
                    lines.forEach { line ->
                        if (line.isNotBlank()) {
                            synchronized(recentLines) {
                                if (recentLines.size >= 8) recentLines.removeFirst()
                                recentLines.addLast(line)
                            }
                            onLog(line)
                            when {
                                line.contains("AUTH_FAILED", ignoreCase = true) -> {
                                    failureReason.set("Authentification OpenVPN refusée (AUTH_FAILED).")
                                    connectedLatch.countDown()
                                }
                                line.contains("VERIFY ERROR", ignoreCase = true) ||
                                    line.contains("TLS Error", ignoreCase = true) ||
                                    line.contains("OpenSSL: error", ignoreCase = true) ||
                                    line.contains("Exiting due to fatal error", ignoreCase = true) -> {
                                    failureReason.compareAndSet(null, line.take(180))
                                }
                                line.contains("Initialization Sequence Completed", ignoreCase = true) -> {
                                    connectedLatch.countDown()
                                }
                            }
                        }
                    }
                }
            }
            if (active.get() && connectedLatch.count > 0) {
                val tail = synchronized(recentLines) { recentLines.lastOrNull() }
                failureReason.compareAndSet(null, tail ?: "Processus OpenVPN arrêté prématurément.")
                connectedLatch.countDown()
            }
        }

        val ok = connectedLatch.await(timeoutMs, TimeUnit.MILLISECONDS)
        val failMsg = failureReason.get()
        if (!ok || !failMsg.isNullOrBlank() || !proc.isAlive) {
            val errMsg = failMsg ?: if (!proc.isAlive) "OpenVPN fermé prématurément" else "Délai OpenVPN dépassé"
            stop()
            throw IllegalStateException(errMsg)
        }
    }

    fun stop() {
        active.set(false)
        runCatching { process?.destroy() }
        process = null
        runCatching { ctlServer?.close() }
        ctlServer = null
    }
}
