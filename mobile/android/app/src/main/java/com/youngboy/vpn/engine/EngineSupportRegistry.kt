package com.youngboy.vpn.engine

import com.youngboy.vpn.model.VpnProtocolType
import java.io.File

data class EngineCapability(
    val protocol: VpnProtocolType,
    val supported: Boolean,
    val requiredNativeLibrary: String?,
    val reason: String
)

/**
 * Registre strict des capacités réelles du noyau Android.
 * Vérifie la présence effective des bibliothèques natives (.so) dans applicationInfo.nativeLibraryDir
 * avant d'autoriser une connexion. Ne simule JAMAIS un statut CONNECTÉ sans moteur réel.
 */
object EngineSupportRegistry {

    fun checkSupport(
        protocol: VpnProtocolType,
        nativeLibDir: String? = null
    ): EngineCapability {
        return when (protocol) {
            VpnProtocolType.SSH,
            VpnProtocolType.SSH_UDP -> EngineCapability(
                protocol = protocol,
                supported = true,
                requiredNativeLibrary = null,
                reason = "Moteur SSH + HTTP Split/TLS-SNI actif."
            )
            VpnProtocolType.UDP -> EngineCapability(
                protocol = protocol,
                supported = true,
                requiredNativeLibrary = null,
                reason = "Moteur UDP Custom natif (DatagramSocket protégé + port-hopping) actif."
            )
            VpnProtocolType.OVPN -> {
                val hasOvpn = hasNativeLib(nativeLibDir, "libovpnexec.so")
                val hasFd = hasNativeLib(nativeLibDir, "libybfdpass.so")
                val ok = hasOvpn && hasFd
                EngineCapability(
                    protocol = protocol,
                    supported = ok,
                    requiredNativeLibrary = "libovpnexec.so",
                    reason = if (ok) {
                        "Moteur OpenVPN natif (libovpnexec.so) + pont CloudFront WS prêts."
                    } else {
                        "Pont CloudFront WS/Split prêt, mais libovpnexec.so/libybfdpass.so manquent dans cet APK."
                    }
                )
            }
            VpnProtocolType.SLOWDNS -> {
                val hasLib = hasNativeLib(nativeLibDir, "libdnstt.so")
                EngineCapability(
                    protocol = protocol,
                    supported = hasLib,
                    requiredNativeLibrary = "libdnstt.so",
                    reason = if (hasLib) {
                        "Moteur SlowDNS (libdnstt.so) prêt."
                    } else {
                        "Binaire natif SlowDNS (libdnstt.so) non compilé dans cet APK."
                    }
                )
            }
            VpnProtocolType.V2RAY -> {
                val hasLib = hasNativeLib(nativeLibDir, "libxray.so") || hasNativeLib(nativeLibDir, "libv2ray.so")
                EngineCapability(
                    protocol = protocol,
                    supported = hasLib,
                    requiredNativeLibrary = "libxray.so",
                    reason = if (hasLib) {
                        "Moteur V2Ray/Xray-core (libxray.so) prêt."
                    } else {
                        "Bibliothèque native V2Ray/Xray (libxray.so) non compilée dans cet APK."
                    }
                )
            }
            VpnProtocolType.HYSTERIA2 -> {
                val hasLib = hasNativeLib(nativeLibDir, "libhysteria2.so")
                EngineCapability(
                    protocol = protocol,
                    supported = hasLib,
                    requiredNativeLibrary = "libhysteria2.so",
                    reason = if (hasLib) {
                        "Moteur Hysteria2 QUIC (libhysteria2.so) prêt."
                    } else {
                        "Binaire natif Hysteria2/QUIC (libhysteria2.so) non compilé dans cet APK."
                    }
                )
            }
            VpnProtocolType.WRG -> {
                val hasLib = hasNativeLib(nativeLibDir, "libwg-go.so")
                EngineCapability(
                    protocol = protocol,
                    supported = hasLib,
                    requiredNativeLibrary = "libwg-go.so",
                    reason = if (hasLib) {
                        "Moteur WireGuard (libwg-go.so) + pont WebSocket WRG prêts."
                    } else {
                        "Pont WebSocket WRG prêt, mais libwg-go.so manque dans cet APK."
                    }
                )
            }
        }
    }

    private fun hasNativeLib(nativeLibDir: String?, fileName: String): Boolean {
        if (nativeLibDir.isNullOrBlank()) return false
        return runCatching { File(nativeLibDir, fileName).exists() }.getOrDefault(false)
    }
}
