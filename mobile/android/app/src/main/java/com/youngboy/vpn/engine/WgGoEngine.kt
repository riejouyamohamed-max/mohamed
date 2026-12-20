package com.youngboy.vpn.engine

import android.content.Context
import android.os.ParcelFileDescriptor
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.util.SharedLibraryLoader
import com.youngboy.vpn.model.WrgConfig
import java.util.Base64
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * Contrôleur WireGuard Go (libwg-go.so) pour Orange WRG.
 * Utilise le TUN FD de YoungBoyVpnService et achemine les paquets chiffrés
 * vers le pont local UDP <-> WebSocket (127.0.0.1:<localUdpPort>).
 */
class WgGoEngine(
    private val context: Context,
    private val protectSocketFd: (Int) -> Boolean,
    private val onLog: (String) -> Unit
) {
    private val active = AtomicBoolean(false)
    private val handleRef = AtomicInteger(-1)

    fun isRunning(): Boolean = active.get() && handleRef.get() >= 0

    fun start(cfg: WrgConfig, localUdpPort: Int, tunPfd: ParcelFileDescriptor) {
        stop()
        ensureNativeLoaded()
        val uapi = buildUapiConfig(cfg, localUdpPort)
        val tunFd = tunPfd.detachFd()
        val handle = try {
            val turnOnMethod = GoBackend::class.java
                .getDeclaredMethod("wgTurnOn", String::class.java, Int::class.javaPrimitiveType, String::class.java)
                .apply { isAccessible = true }
            (turnOnMethod.invoke(null, "ybwrg0", tunFd, uapi) as? Int) ?: -1
        } catch (err: Throwable) {
            runCatching { ParcelFileDescriptor.adoptFd(tunFd).close() }
            throw err
        }
        if (handle < 0) {
            runCatching { ParcelFileDescriptor.adoptFd(tunFd).close() }
            throw IllegalStateException("Échec démarrage moteur WireGuard Go (code=$handle).")
        }
        handleRef.set(handle)
        active.set(true)

        runCatching {
            val sockV4Method = GoBackend::class.java
                .getDeclaredMethod("wgGetSocketV4", Int::class.javaPrimitiveType)
                .apply { isAccessible = true }
            val fd4 = (sockV4Method.invoke(null, handle) as? Int) ?: -1
            if (fd4 >= 0) protectSocketFd(fd4)
        }
        runCatching {
            val sockV6Method = GoBackend::class.java
                .getDeclaredMethod("wgGetSocketV6", Int::class.javaPrimitiveType)
                .apply { isAccessible = true }
            val fd6 = (sockV6Method.invoke(null, handle) as? Int) ?: -1
            if (fd6 >= 0) protectSocketFd(fd6)
        }

        onLog("Moteur WireGuard (libwg-go.so) actif -> 127.0.0.1:$localUdpPort (handle=$handle)")
    }

    fun readTrafficBytes(): Pair<Long, Long> {
        val h = handleRef.get()
        if (h < 0 || !active.get()) return 0L to 0L
        return runCatching {
            val getCfgMethod = GoBackend::class.java
                .getDeclaredMethod("wgGetConfig", Int::class.javaPrimitiveType)
                .apply { isAccessible = true }
            val raw = (getCfgMethod.invoke(null, h) as? String).orEmpty()
            var rx = 0L
            var tx = 0L
            for (line in raw.lineSequence()) {
                when {
                    line.startsWith("rx_bytes=") -> rx += line.substringAfter('=').trim().toLongOrNull() ?: 0L
                    line.startsWith("tx_bytes=") -> tx += line.substringAfter('=').trim().toLongOrNull() ?: 0L
                }
            }
            rx to tx
        }.getOrDefault(0L to 0L)
    }

    fun stop() {
        active.set(false)
        val h = handleRef.getAndSet(-1)
        if (h >= 0) {
            runCatching {
                val turnOffMethod = GoBackend::class.java
                    .getDeclaredMethod("wgTurnOff", Int::class.javaPrimitiveType)
                    .apply { isAccessible = true }
                turnOffMethod.invoke(null, h)
            }
        }
    }

    private fun ensureNativeLoaded() {
        val directOk = runCatching {
            System.loadLibrary("wg-go")
            true
        }.getOrDefault(false)
        if (!directOk) {
            SharedLibraryLoader.loadSharedLibrary(context, "wg-go")
        }
    }

    companion object {
        fun base64KeyToHex(b64Key: String): String {
            val bytes = Base64.getDecoder().decode(b64Key.trim())
            require(bytes.size == 32) { "Clé WireGuard invalide (attendu 32 octets, reçu ${bytes.size})." }
            val hex = StringBuilder(64)
            for (b in bytes) {
                val v = b.toInt() and 0xFF
                hex.append("0123456789abcdef"[v ushr 4])
                hex.append("0123456789abcdef"[v and 0x0F])
            }
            return hex.toString()
        }

        fun buildUapiConfig(cfg: WrgConfig, localUdpPort: Int): String {
            val privHex = base64KeyToHex(cfg.privateKey)
            val pubHex = base64KeyToHex(cfg.serverPublicKey)
            val port = localUdpPort.coerceIn(1, 65535)
            return buildString {
                append("private_key=").append(privHex).append('\n')
                append("replace_peers=true\n")
                append("public_key=").append(pubHex).append('\n')
                append("endpoint=127.0.0.1:").append(port).append('\n')
                append("allowed_ip=0.0.0.0/0\n")
                append("persistent_keepalive_interval=25\n")
            }
        }
    }
}
