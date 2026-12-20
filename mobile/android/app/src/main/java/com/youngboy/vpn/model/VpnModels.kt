package com.youngboy.vpn.model

import org.json.JSONArray
import org.json.JSONObject

enum class VpnProtocolType(val code: Int, val badge: String) {
    OVPN(0, "OVPN"),
    SSH(1, "SSH"),
    SLOWDNS(2, "SLOWDNS"),
    UDP(3, "UDP"),
    V2RAY(4, "V2RAY"),
    HYSTERIA2(5, "HYSTERIA2"),
    SSH_UDP(6, "SSH+UDP"),
    WRG(7, "WRG");

    companion object {
        fun fromCode(code: Int): VpnProtocolType =
            entries.firstOrNull { it.code == code } ?: SSH

        fun fromProtocolMode(mode: String): VpnProtocolType = when (mode.lowercase()) {
            "ovpn", "openvpn" -> OVPN
            "slowdns", "dnstt" -> SLOWDNS
            "udp_custom", "udp", "zivpn" -> UDP
            "v2ray", "vless", "vmess" -> V2RAY
            "hysteria2", "hysteria1" -> HYSTERIA2
            "ssh_udp" -> SSH_UDP
            "wrg", "wireguard", "wireguard_ws" -> WRG
            else -> SSH
        }
    }
}

enum class TweakFilterTab {
    LOCAL,
    ALL
}

data class SlowDnsServerConfig(
    val dnsttNs: String = "",
    val dnsttKey: String = ""
)

data class UdpCatalogConfig(
    val useCustomObfs: Boolean = false,
    val udpObfs: String = "",
    val udpMode: Int = 0,
    val udpOpenPort: String = ""
)

data class V2rayServerConfig(
    val uuid: String = "",
    val path: String = "",
    val v2rayType: Int = 0,
    val v2rayDnsMode: Int = 0,
    val allowInsecure: Boolean = false
)

data class WrgConfig(
    val relayId: Int = 1,
    val label: String = "",
    val displayName: String = "",
    val country: String = "",
    val flag: String = "",
    val privateKey: String = "",
    val address: String = "",
    val serverPublicKey: String = "",
    val endpointHost: String = "",
    val endpointPort: Int = 80,
    val wsPath: String = "/wg",
    val hostHeader: String = "",
    val dns: String = "1.1.1.1"
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("relayId", relayId)
        put("label", label)
        put("displayName", displayName)
        put("country", country)
        put("flag", flag)
        put("privateKey", privateKey)
        put("address", address)
        put("serverPublicKey", serverPublicKey)
        put("endpointHost", endpointHost)
        put("endpointPort", endpointPort)
        put("wsPath", wsPath)
        put("hostHeader", hostHeader)
        put("dns", dns)
    }

    companion object {
        fun fromJson(obj: JSONObject?): WrgConfig? {
            if (obj == null) return null
            val endpointHost = obj.optString("endpointHost", "").trim()
            val privateKey = obj.optString("privateKey", "").trim()
            val serverPublicKey = obj.optString("serverPublicKey", "").trim()
            val address = obj.optString("address", "").trim()
            if (endpointHost.isBlank() || privateKey.isBlank() || serverPublicKey.isBlank() || address.isBlank()) {
                return null
            }
            return WrgConfig(
                relayId = obj.optInt("relayId", 1),
                label = obj.optString("label", "orange-wrg").trim(),
                displayName = obj.optString("displayName", obj.optString("label", "Orange WRG")).trim(),
                country = obj.optString("country", "").trim(),
                flag = obj.optString("flag", "🌐").trim(),
                privateKey = privateKey,
                address = address,
                serverPublicKey = serverPublicKey,
                endpointHost = endpointHost,
                endpointPort = obj.optInt("endpointPort", 80).coerceIn(1, 65535),
                wsPath = obj.optString("wsPath", "/wg").ifBlank { "/wg" },
                hostHeader = obj.optString("hostHeader", endpointHost).ifBlank { endpointHost },
                dns = obj.optString("dns", "1.1.1.1").ifBlank { "1.1.1.1" }
            )
        }
    }
}

data class CatalogServer(
    val id: String,
    val index: Int,
    val name: String,
    val flag: String,
    val info: String,
    val protocol: VpnProtocolType,
    val rawServerIpHost: String,
    val hosts: List<String>,
    val serverHttpHost: String = "",
    val cloudFrontDns: Boolean = false,
    val openVpnUdpPort: Int = 110,
    val tcpPort: Int = 1194,
    val sslPort: Int = 443,
    val dropBearPort: Int = 80,
    val proxyPort: Int = 80,
    val serverDnsMode: Int = 0,
    val useCustomOvpnCert: Boolean = false,
    val openVpnCertificate: String = "",
    val autoLogin: Boolean = true,
    val username: String = "",
    val password: String = "",
    val slowDns: SlowDnsServerConfig? = null,
    val udp: UdpCatalogConfig? = null,
    val v2ray: V2rayServerConfig? = null,
    val wrg: WrgConfig? = null,
    val latencyMs: Long? = null,
    val reachable: Boolean? = null
) {
    val primaryHost: String
        get() = hosts.firstOrNull().orEmpty()
            .ifBlank { wrg?.endpointHost.orEmpty() }
            .ifBlank { slowDns?.dnsttNs.orEmpty() }
}

data class NetworkTweak(
    val id: String,
    val index: Int,
    val name: String,
    val flag: String = "",
    val info: String = "",
    val mode: Int = 2,
    val sni: String = "",
    val payload: String = "",
    val customProxy: Boolean = false,
    val proxyHost: String = "",
    val proxyPort: Int = 80,
    val useOvpnServer: Boolean = false,
    val useSshServer: Boolean = false,
    val useWrgServer: Boolean = false,
    val wsPath: String = "",
    val dnsHost: String = "",
    val serverDnsMode: Int = 0,
    val vDnsMode: Int = 0,
    val v2rayJson: String = "",
    val v2Sni: String = "",
    val useV2rayConfig: Boolean = false,
    val allowInsecure: Boolean = false,
    val isCameroon: Boolean = false
)

data class LogEntry(
    val tsMs: Long,
    val level: String,
    val message: String
)

data class SpeedBoostConfig(
    val enabled: Boolean = true,
    val tcpNoDelay: Boolean = true,
    val recvBufferBytes: Int = 262_144,
    val sendBufferBytes: Int = 262_144,
    val sshWindowSize: Int = 2_097_152,
    val sshPacketSize: Int = 32_768,
    val keepAliveIntervalSec: Int = 20,
    val keepAliveMaxMissed: Int = 3,
    val multiStreamProbes: Int = 2,
    val autoSwitchThresholdPct: Int = 35
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("enabled", enabled)
        put("tcpNoDelay", tcpNoDelay)
        put("recvBufferBytes", recvBufferBytes)
        put("sendBufferBytes", sendBufferBytes)
        put("sshWindowSize", sshWindowSize)
        put("sshPacketSize", sshPacketSize)
        put("keepAliveIntervalSec", keepAliveIntervalSec)
        put("keepAliveMaxMissed", keepAliveMaxMissed)
        put("multiStreamProbes", multiStreamProbes)
        put("autoSwitchThresholdPct", autoSwitchThresholdPct)
    }

    companion object {
        fun fromJson(obj: JSONObject?): SpeedBoostConfig {
            if (obj == null) return SpeedBoostConfig()
            return SpeedBoostConfig(
                enabled = obj.optBoolean("enabled", true),
                tcpNoDelay = obj.optBoolean("tcpNoDelay", true),
                recvBufferBytes = obj.optInt("recvBufferBytes", 262_144),
                sendBufferBytes = obj.optInt("sendBufferBytes", 262_144),
                sshWindowSize = obj.optInt("sshWindowSize", 2_097_152),
                sshPacketSize = obj.optInt("sshPacketSize", 32_768),
                keepAliveIntervalSec = obj.optInt("keepAliveIntervalSec", 20),
                keepAliveMaxMissed = obj.optInt("keepAliveMaxMissed", 3),
                multiStreamProbes = obj.optInt("multiStreamProbes", 2),
                autoSwitchThresholdPct = obj.optInt("autoSwitchThresholdPct", 35)
            )
        }
    }
}

data class UdpTunnelConfig(
    val enabled: Boolean = false,
    val protocolMode: String = "ssh_payload",
    val udpPort: Int = 41234,
    val portHopping: String = "20000-50000",
    val obfsType: String = "salamander",
    val obfsPassword: String = "",
    val intervalSec: Int = 15,
    val bufferKb: Int = 256,
    val mtu: Int = 1400,
    val upMbps: Int = 30,
    val downMbps: Int = 100,
    val badVpnPort: Int = 7300,
    val dnsUdpForward: Boolean = true
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("enabled", enabled)
        put("protocolMode", protocolMode)
        put("udpPort", udpPort)
        put("portHopping", portHopping)
        put("obfsType", obfsType)
        put("obfsPassword", obfsPassword)
        put("intervalSec", intervalSec)
        put("bufferKb", bufferKb)
        put("mtu", mtu)
        put("upMbps", upMbps)
        put("downMbps", downMbps)
        put("badVpnPort", badVpnPort)
        put("dnsUdpForward", dnsUdpForward)
    }

    companion object {
        fun fromJson(obj: JSONObject?): UdpTunnelConfig {
            if (obj == null) return UdpTunnelConfig()
            val mode = obj.optString("protocolMode", "ssh_payload").ifBlank { "ssh_payload" }
            val defaultEnabled = mode == "udp_custom" || mode == "hysteria2" || mode == "hysteria1" || mode == "ssh_udp" || mode == "udp"
            val enabled = if (obj.has("enabled")) obj.optBoolean("enabled", defaultEnabled) else defaultEnabled
            return UdpTunnelConfig(
                enabled = if (mode == "ssh_payload" || mode == "ssh") false else enabled,
                protocolMode = mode,
                udpPort = obj.optInt("udpPort", 41234).coerceIn(1, 65535),
                portHopping = obj.optString("portHopping", "20000-50000"),
                obfsType = obj.optString("obfsType", "salamander"),
                obfsPassword = obj.optString("obfsPassword", ""),
                intervalSec = obj.optInt("intervalSec", 15).coerceIn(1, 120),
                bufferKb = obj.optInt("bufferKb", 256).coerceIn(32, 4096),
                mtu = obj.optInt("mtu", 1400).coerceIn(512, 1500),
                upMbps = obj.optInt("upMbps", 30).coerceIn(1, 1000),
                downMbps = obj.optInt("downMbps", 100).coerceIn(1, 2000),
                badVpnPort = obj.optInt("badVpnPort", 7300).coerceIn(1, 65535),
                dnsUdpForward = obj.optBoolean("dnsUdpForward", true)
            )
        }
    }
}

data class VpnProfileConfig(
    val id: String,
    val label: String,
    val sourceFormat: String,
    val sshhost: String,
    val port: Int,
    val sshuser: String,
    val sshpass: String,
    val front: String,
    val distribution: String,
    val backend: String,
    val payload: String,
    val fallbackHosts: List<String> = listOf("m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com"),
    val boost: SpeedBoostConfig = SpeedBoostConfig(),
    val protocolMode: String = "ssh_payload",
    val udpConfig: UdpTunnelConfig = UdpTunnelConfig(),
    val expiresAt: Long = 0L,
    val onlineCode: String? = null,
    val sni: String = "",
    val proxyHost: String = "",
    val proxyPort: Int = 80,
    val useTls: Boolean = false,
    val ovpnCertificate: String = "",
    val slowDnsNs: String = "",
    val slowDnsKey: String = "",
    val v2rayUri: String = "",
    val wrgConfig: WrgConfig? = null,
    val hysteria: HysteriaConfig? = null
) {
    fun isExpired(nowMs: Long = System.currentTimeMillis()): Boolean =
        expiresAt > 0L && expiresAt <= nowMs

    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("label", label)
        put("sourceFormat", sourceFormat)
        put("sshhost", sshhost)
        put("port", port)
        put("sshuser", sshuser)
        put("sshpass", sshpass)
        put("front", front)
        put("distribution", distribution)
        put("backend", backend)
        put("payload", payload)
        put("fallbackHosts", JSONArray(fallbackHosts))
        put("boost", boost.toJson())
        put("protocolMode", protocolMode)
        put("udpConfig", udpConfig.toJson())
        put("expiresAt", expiresAt)
        if (onlineCode != null) put("onlineCode", onlineCode)
        if (sni.isNotBlank()) put("sni", sni)
        if (proxyHost.isNotBlank()) put("proxyHost", proxyHost)
        put("proxyPort", proxyPort)
        put("useTls", useTls)
        if (ovpnCertificate.isNotBlank()) put("ovpnCertificate", ovpnCertificate)
        if (slowDnsNs.isNotBlank()) put("slowDnsNs", slowDnsNs)
        if (slowDnsKey.isNotBlank()) put("slowDnsKey", slowDnsKey)
        if (v2rayUri.isNotBlank()) put("v2rayUri", v2rayUri)
        if (wrgConfig != null) put("wrgConfig", wrgConfig.toJson())
        if (hysteria != null) put("hysteria", hysteria.toJson())
    }

    companion object {
        fun fromJson(obj: JSONObject): VpnProfileConfig {
            val hosts = mutableListOf<String>()
            val arr = obj.optJSONArray("fallbackHosts")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val v = arr.optString(i).trim()
                    if (v.isNotEmpty()) hosts.add(v)
                }
            }
            if (hosts.isEmpty()) {
                hosts.addAll(listOf("m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com"))
            }
            val parsedUdp = UdpTunnelConfig.fromJson(obj.optJSONObject("udpConfig"))
            val parsedWrg = WrgConfig.fromJson(obj.optJSONObject("wrgConfig"))
            val parsedHysteria = obj.optJSONObject("hysteria")?.let { HysteriaConfig.fromJson(it) }
            val mode = obj.optString("protocolMode", "").ifBlank {
                if (parsedWrg != null) "wrg" else parsedUdp.protocolMode.ifBlank { "ssh_payload" }
            }
            val udpEnabled = if (mode == "ssh_payload" || mode == "wrg") false else (parsedUdp.enabled || mode == "udp_custom" || mode == "hysteria2" || mode == "hysteria1" || mode == "udp")
            return VpnProfileConfig(
                id = obj.optString("id", obj.optString("sshuser", "profile")),
                label = obj.optString("label", "YoungBoy Tunnel"),
                sourceFormat = obj.optString("sourceFormat", "api"),
                sshhost = obj.optString("sshhost", "m.batch.com"),
                port = obj.optInt("port", 80),
                sshuser = obj.optString("sshuser", ""),
                sshpass = obj.optString("sshpass", ""),
                front = obj.optString("front", obj.optString("sshhost", "m.batch.com")),
                distribution = obj.optString("distribution", "d16l6nb4do0zu4.cloudfront.net"),
                backend = obj.optString("backend", "crashlyticsreports-pa.googleapis.com"),
                payload = obj.optString("payload", ""),
                fallbackHosts = hosts,
                boost = SpeedBoostConfig.fromJson(obj.optJSONObject("boost")),
                protocolMode = mode,
                udpConfig = parsedUdp.copy(enabled = udpEnabled, protocolMode = mode),
                expiresAt = obj.optLong("expiresAt", obj.optLong("expires", 0L)),
                onlineCode = obj.optString("onlineCode", "").ifBlank { null },
                sni = obj.optString("sni", ""),
                proxyHost = obj.optString("proxyHost", ""),
                proxyPort = obj.optInt("proxyPort", 80),
                useTls = obj.optBoolean("useTls", false),
                ovpnCertificate = obj.optString("ovpnCertificate", ""),
                slowDnsNs = obj.optString("slowDnsNs", ""),
                slowDnsKey = obj.optString("slowDnsKey", ""),
                v2rayUri = obj.optString("v2rayUri", ""),
                wrgConfig = parsedWrg,
                hysteria = parsedHysteria
            )
        }
    }
}

object CatalogPayloadResolver {

    fun splitHosts(rawServerIpHost: String): List<String> =
        rawServerIpHost
            .split(';')
            .map { it.trim() }
            .filter { it.isNotEmpty() }

    fun resolveProxyHost(tweakProxyHost: String, server: CatalogServer): String {
        val raw = tweakProxyHost.trim()
        if (raw.isEmpty() || raw.equals("[Default]", ignoreCase = true)) {
            return server.primaryHost
        }
        return raw
    }

    fun renderPayload(
        rawPayload: String,
        hostHeader: String,
        port: Int,
        userAgent: String = "YoungBoyVPN/2.0-Android"
    ): String {
        if (rawPayload.isBlank()) return ""
        val normalized = rawPayload
            .replace("\\r", "\r")
            .replace("\\n", "\n")
            .replace("[crlf]", "\r\n", ignoreCase = true)
            .replace("[lf]", "\n", ignoreCase = true)
            .replace("[cr]", "\r", ignoreCase = true)
            .replace("[ua]", userAgent, ignoreCase = true)
            .replace("[host_port]", "$hostHeader:$port", ignoreCase = true)
            .replace("[host]", hostHeader, ignoreCase = true)
        return if (normalized.endsWith("\r\n\r\n")) normalized else "$normalized\r\n\r\n"
    }

    fun patchOvpnProfile(
        rawCertificate: String,
        localBridgeHost: String = "127.0.0.1",
        localBridgePort: Int
    ): String {
        val lines = rawCertificate.lines().map { line ->
            val t = line.trim()
            when {
                t.startsWith("remote ", ignoreCase = true) -> "remote $localBridgeHost $localBridgePort"
                t.startsWith("port ", ignoreCase = true) -> "port $localBridgePort"
                else -> line
            }
        }
        return lines.joinToString("\n")
    }

    fun buildExecutionProfile(
        server: CatalogServer,
        tweak: NetworkTweak?,
        boostEnabled: Boolean = true
    ): VpnProfileConfig {
        val protoMode = when (server.protocol) {
            VpnProtocolType.OVPN -> "ovpn"
            VpnProtocolType.SSH -> "ssh_payload"
            VpnProtocolType.SLOWDNS -> "slowdns"
            VpnProtocolType.UDP -> "udp_custom"
            VpnProtocolType.V2RAY -> "v2ray"
            VpnProtocolType.HYSTERIA2 -> "hysteria2"
            VpnProtocolType.SSH_UDP -> "ssh_udp"
            VpnProtocolType.WRG -> "wrg"
        }

        val resolvedProxy = tweak?.let { resolveProxyHost(it.proxyHost, server) }.orEmpty()
        val connectHost = if (server.protocol == VpnProtocolType.WRG) {
            server.wrg?.endpointHost.orEmpty().ifBlank { resolvedProxy.ifBlank { server.primaryHost } }
        } else {
            resolvedProxy.ifBlank { server.primaryHost }
        }
        val useTls = if (server.protocol == VpnProtocolType.WRG) false else (tweak?.let { it.mode in setOf(3, 5, 6) } ?: (server.protocol == VpnProtocolType.V2RAY))
        val connectPort = when {
            server.protocol == VpnProtocolType.WRG -> server.wrg?.endpointPort ?: 80
            tweak != null && tweak.proxyPort in 1..65535 && resolvedProxy.isNotBlank() -> tweak.proxyPort
            server.protocol == VpnProtocolType.UDP -> 41234
            useTls -> server.sslPort
            server.protocol == VpnProtocolType.OVPN -> server.tcpPort
            else -> server.dropBearPort
        }

        val udpOpenPortStr = server.udp?.udpOpenPort.orEmpty().ifBlank { "20000-50000" }
        val firstUdpPort = udpOpenPortStr.split('-', ',').firstOrNull()?.trim()?.toIntOrNull() ?: 41234

        val effectiveV2rayUri = when {
            tweak != null && tweak.useV2rayConfig && tweak.v2rayJson.isNotBlank() -> tweak.v2rayJson
            server.protocol == VpnProtocolType.V2RAY && server.v2ray != null && server.v2ray.uuid.isNotBlank() -> {
                val hostAddr = server.primaryHost.ifBlank { connectHost }
                val sniVal = (tweak?.sni?.ifBlank { tweak.v2Sni } ?: hostAddr).ifBlank { hostAddr }
                val pathEnc = java.net.URLEncoder.encode(server.v2ray.path.ifBlank { "/" }, "UTF-8")
                val insecureFlag = if (server.v2ray.allowInsecure || tweak?.allowInsecure == true) 1 else 0
                "vless://${server.v2ray.uuid}@$hostAddr:${server.sslPort}?path=$pathEnc&security=tls&encryption=none&type=ws&host=$hostAddr&sni=$sniVal&allowInsecure=$insecureFlag#${java.net.URLEncoder.encode(server.name, "UTF-8")}"
            }
            else -> tweak?.v2rayJson.orEmpty()
        }

        return VpnProfileConfig(
            id = "cat-${server.id}-${tweak?.id ?: "direct"}",
            label = if (tweak != null) "${server.name} · ${tweak.name}" else server.name,
            sourceFormat = if (server.protocol == VpnProtocolType.WRG) "wrg-catalog" else "catalog",
            sshhost = connectHost.ifBlank { "127.0.0.1" },
            port = connectPort.coerceIn(1, 65535),
            sshuser = server.username.ifBlank { "youngboy" },
            sshpass = server.password,
            front = server.wrg?.hostHeader ?: resolvedProxy.ifBlank { server.primaryHost },
            distribution = server.primaryHost,
            backend = server.wrg?.wsPath ?: (tweak?.sni?.ifBlank { "crashlyticsreports-pa.googleapis.com" } ?: "crashlyticsreports-pa.googleapis.com"),
            payload = if (server.protocol == VpnProtocolType.WRG) "" else tweak?.payload.orEmpty(),
            fallbackHosts = server.hosts.ifEmpty { listOf(connectHost) },
            boost = SpeedBoostConfig(enabled = boostEnabled),
            protocolMode = protoMode,
            udpConfig = UdpTunnelConfig(
                enabled = server.protocol == VpnProtocolType.UDP || server.protocol == VpnProtocolType.HYSTERIA2,
                protocolMode = protoMode,
                udpPort = firstUdpPort.coerceIn(1, 65535),
                portHopping = udpOpenPortStr,
                obfsType = if (server.udp?.udpObfs?.isNotBlank() == true) "salamander" else "none",
                obfsPassword = server.udp?.udpObfs.orEmpty()
            ),
            expiresAt = 0L,
            sni = server.wrg?.hostHeader ?: tweak?.sni.orEmpty(),
            proxyHost = resolvedProxy,
            proxyPort = tweak?.proxyPort ?: 80,
            useTls = useTls,
            ovpnCertificate = server.openVpnCertificate,
            slowDnsNs = server.slowDns?.dnsttNs.orEmpty(),
            slowDnsKey = server.slowDns?.dnsttKey.orEmpty(),
            v2rayUri = effectiveV2rayUri,
            wrgConfig = server.wrg
        )
    }
}

data class SmartServerNode(
    val key: String,
    val name: String,
    val city: String,
    val domain: String,
    val port: Int,
    val available: Boolean,
    val reachable: Boolean,
    val latencyMs: Double?,
    val jitterMs: Double?,
    val stabilityPct: Double,
    val mbps: Double?,
    val speedScore: Double,
    val qualityLabel: String,
    val recommended: Boolean,
    val selectionReason: String
)

enum class TunnelState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    RECONNECTING,
    ERROR
}

data class TunnelStats(
    val state: TunnelState = TunnelState.DISCONNECTED,
    val activeServerName: String = "Aucun",
    val activeSshHost: String = "—",
    val activeProtocolMode: String = "ssh_payload",
    val localIp: String = "172.16.0.1",
    val configVersion: String = "4.2.7",
    val pingMs: Long? = null,
    val downloadMbps: Double = 0.0,
    val uploadMbps: Double = 0.0,
    val downloadKbPerSec: Double = 0.0,
    val uploadKbPerSec: Double = 0.0,
    val rxBytes: Long = 0L,
    val txBytes: Long = 0L,
    val connectedAtMs: Long = 0L,
    val failoverCount: Int = 0,
    val autoSelected: Boolean = true,
    val statusMessage: String = "Prêt à connecter",
    val localSocksPort: Int = 10808
)

data class AppSettings(
    val apiBaseUrl: String = "",
    val autoReconnect: Boolean = true,
    val smartSelection: Boolean = true,
    val speedBoostEnabled: Boolean = true,
    val notificationsEnabled: Boolean = true,
    val selectedServerKey: String = "auto",
    val activeProfileId: String? = null,
    val selectedCatalogServerId: String = "auto",
    val selectedTweakId: String = "",
    val customModeEnabled: Boolean = false
)

data class AuthUserInfo(
    val id: Int,
    val username: String,
    val role: String,
    val dailyUsed: Int = 0,
    val dailyLimit: Int = 0,
    val retentionDays: Int = 4
)
