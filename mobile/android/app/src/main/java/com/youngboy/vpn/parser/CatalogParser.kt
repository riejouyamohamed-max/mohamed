package com.youngboy.vpn.parser

import com.youngboy.vpn.model.CatalogPayloadResolver
import com.youngboy.vpn.model.CatalogServer
import com.youngboy.vpn.model.NetworkTweak
import com.youngboy.vpn.model.SlowDnsServerConfig
import com.youngboy.vpn.model.UdpCatalogConfig
import com.youngboy.vpn.model.V2rayServerConfig
import com.youngboy.vpn.model.VpnProtocolType
import com.youngboy.vpn.model.WrgConfig
import org.json.JSONObject

data class ParsedCatalog(
    val version: String,
    val message: String,
    val defTimeMin: Int,
    val addTimeMin: Int,
    val servers: List<CatalogServer>,
    val tweaks: List<NetworkTweak>
)

object CatalogParser {

    fun parse(rawJson: String): ParsedCatalog {
        val trimmed = rawJson.trim()
        require(trimmed.isNotEmpty()) { "Catalogue JSON vide." }
        val rootObj = JSONObject(trimmed)
        val root = if (rootObj.has("rawCatalog") && rootObj.optJSONObject("rawCatalog") != null) {
            rootObj.getJSONObject("rawCatalog")
        } else {
            rootObj
        }

        val serversArr = root.optJSONArray("Servers")
        val servers = mutableListOf<CatalogServer>()
        if (serversArr != null) {
            for (i in 0 until serversArr.length()) {
                val s = serversArr.optJSONObject(i) ?: continue
                val proto = VpnProtocolType.fromCode(s.optInt("Protocol", 0))
                val rawHost = s.optString("ServerIPHost", "").trim()
                val hosts = CatalogPayloadResolver.splitHosts(rawHost)

                val slowDnsObj = s.optJSONObject("SlowDNS")
                val slowDns = if (slowDnsObj != null) {
                    SlowDnsServerConfig(
                        dnsttNs = slowDnsObj.optString("DNSTTNS", "").trim(),
                        dnsttKey = slowDnsObj.optString("DNSTTKey", "").trim()
                    )
                } else null

                val udpObj = s.optJSONObject("UDP")
                val udp = if (udpObj != null) {
                    UdpCatalogConfig(
                        useCustomObfs = udpObj.optBoolean("useCustomObfs", false),
                        udpObfs = udpObj.optString("UDPObfs", "").trim(),
                        udpMode = udpObj.optInt("UDPMode", 0),
                        udpOpenPort = udpObj.optString("UDPOpenPort", "").trim()
                    )
                } else null

                val v2Obj = s.optJSONObject("V2ray")
                val v2ray = if (v2Obj != null) {
                    V2rayServerConfig(
                        uuid = v2Obj.optString("UUID", "").trim(),
                        path = v2Obj.optString("Path", "").trim(),
                        v2rayType = v2Obj.optInt("v2rayType", 0),
                        v2rayDnsMode = v2Obj.optInt("v2rayDnsMode", 0),
                        allowInsecure = v2Obj.optBoolean("allowInsecure", false)
                    )
                } else null

                servers.add(
                    CatalogServer(
                        id = "srv-$i",
                        index = i,
                        name = s.optString("Name", "Server ${i + 1}").trim(),
                        flag = s.optString("Flag", "").trim(),
                        info = s.optString("Info", "Stable | Fast | Universal").trim(),
                        protocol = proto,
                        rawServerIpHost = rawHost,
                        hosts = hosts,
                        serverHttpHost = s.optString("ServerHTTPHost", "").trim(),
                        cloudFrontDns = s.optBoolean("CloudFrontDNS", false),
                        openVpnUdpPort = s.optString("OpenVPNUDPPort", "110").toIntOrNull() ?: 110,
                        tcpPort = s.optString("TCPPort", "1194").toIntOrNull() ?: 1194,
                        sslPort = s.optString("SSLPort", "443").toIntOrNull() ?: 443,
                        dropBearPort = s.optString("DropBear", "80").toIntOrNull() ?: 80,
                        proxyPort = s.optString("ProxyPort", "80").toIntOrNull() ?: 80,
                        serverDnsMode = s.optInt("ServerDnsMode", 0),
                        useCustomOvpnCert = s.optBoolean("useCustomOvpnCert", false),
                        openVpnCertificate = s.optString("OpenVPNCertificate", ""),
                        autoLogin = s.optBoolean("AutoLogin", true),
                        username = s.optString("Username", "").trim(),
                        password = s.optString("Password", "").trim(),
                        slowDns = slowDns,
                        udp = udp,
                        v2ray = v2ray
                    )
                )
            }
        }

        val tweaksArr = root.optJSONArray("Tweaks")
        val tweaks = mutableListOf<NetworkTweak>()
        if (tweaksArr != null) {
            for (i in 0 until tweaksArr.length()) {
                val t = tweaksArr.optJSONObject(i) ?: continue
                val name = t.optString("Name", "Tweak ${i + 1}").trim()
                val isCameroon = name.contains("Cameroon", ignoreCase = true) ||
                    name.contains("Cameroun", ignoreCase = true) ||
                    name.contains("Camtel", ignoreCase = true) ||
                    name.contains("🇨🇲")
                tweaks.add(
                    NetworkTweak(
                        id = "twk-$i",
                        index = i,
                        name = name,
                        flag = t.optString("Flag", "").trim(),
                        info = t.optString("Info", "").trim(),
                        mode = t.optInt("Mode", 2),
                        sni = t.optString("Sni", "").trim(),
                        payload = t.optString("Payload", ""),
                        customProxy = t.optBoolean("CustomProxy", false),
                        proxyHost = t.optString("ProxyHost", "").trim(),
                        proxyPort = t.optString("ProxyPort", "80").toIntOrNull() ?: 80,
                        useOvpnServer = t.optBoolean("UseOVPNServer", false),
                        useSshServer = t.optBoolean("UseSSHServer", false),
                        dnsHost = t.optString("DNSHost", "").trim(),
                        serverDnsMode = t.optInt("ServerDnsMode", 0),
                        vDnsMode = t.optInt("VDNSMode", 0),
                        v2rayJson = t.optString("v2rayjson", "").trim(),
                        v2Sni = t.optString("v2Sni", "").trim(),
                        useV2rayConfig = t.optBoolean("useV2rayConfig", false),
                        allowInsecure = t.optBoolean("allowInsecure", false),
                        isCameroon = isCameroon
                    )
                )
            }
        }

        return ParsedCatalog(
            version = root.optString("Version", "4.2.7"),
            message = root.optString("Message", ""),
            defTimeMin = root.optInt("defTime", 360),
            addTimeMin = root.optInt("addTime", 300),
            servers = servers,
            tweaks = tweaks
        )
    }

    fun parseWrgBundle(rawJson: String, startIndex: Int = 1000): Pair<List<CatalogServer>, NetworkTweak?> {
        val trimmed = rawJson.trim()
        if (trimmed.isEmpty()) return emptyList<CatalogServer>() to null
        val root = JSONObject(trimmed)
        val accountName = root.optString("name", "orange-wrg").ifBlank { "orange-wrg" }
        val peerActive = root.optBoolean("peerActive", true)

        val relayList = mutableListOf<WrgConfig>()
        val wgsArr = root.optJSONArray("wgs")
        if (wgsArr != null) {
            for (i in 0 until wgsArr.length()) {
                val cfg = WrgConfig.fromJson(wgsArr.optJSONObject(i)) ?: continue
                relayList.add(cfg)
            }
        }
        if (relayList.isEmpty()) {
            WrgConfig.fromJson(root.optJSONObject("wg"))?.let { relayList.add(it) }
        }
        if (relayList.isEmpty()) return emptyList<CatalogServer>() to null

        val servers = relayList.mapIndexed { idx, wrg ->
            CatalogServer(
                id = "srv-wrg-${wrg.relayId}",
                index = startIndex + idx,
                name = "Orange WRG · ${wrg.flag} ${wrg.displayName} (${wrg.label})",
                flag = wrg.country.lowercase().ifBlank { "cm" },
                info = "WRG ${wrg.hostHeader} · ${wrg.endpointHost}:${wrg.endpointPort}${wrg.wsPath}",
                protocol = VpnProtocolType.WRG,
                rawServerIpHost = wrg.endpointHost,
                hosts = listOf(wrg.endpointHost),
                serverHttpHost = wrg.hostHeader,
                cloudFrontDns = wrg.label.contains("cloudfront", ignoreCase = true),
                tcpPort = wrg.endpointPort,
                sslPort = wrg.endpointPort,
                dropBearPort = wrg.endpointPort,
                proxyPort = wrg.endpointPort,
                autoLogin = peerActive,
                username = accountName,
                wrg = wrg
            )
        }

        val defaultWg = WrgConfig.fromJson(root.optJSONObject("wg")) ?: relayList.first()
        val orangeWrgTweak = NetworkTweak(
            id = "twk-wrg-orange",
            index = startIndex,
            name = "🇨🇲Cameroon Orange WRG ⚡ (WireGuard WS)",
            flag = "cm.png",
            info = "WRG ${defaultWg.hostHeader} -> ${defaultWg.endpointHost}:${defaultWg.endpointPort}${defaultWg.wsPath}",
            mode = 9,
            sni = defaultWg.hostHeader,
            payload = "",
            customProxy = true,
            proxyHost = defaultWg.endpointHost,
            proxyPort = defaultWg.endpointPort,
            useWrgServer = true,
            wsPath = defaultWg.wsPath,
            isCameroon = true
        )

        return servers to orangeWrgTweak
    }
}
