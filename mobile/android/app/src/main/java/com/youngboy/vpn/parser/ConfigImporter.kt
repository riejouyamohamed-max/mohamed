package com.youngboy.vpn.parser

import android.util.Base64
import com.youngboy.vpn.model.SpeedBoostConfig
import com.youngboy.vpn.model.UdpTunnelConfig
import com.youngboy.vpn.model.VpnProfileConfig
import com.youngboy.vpn.model.WrgConfig
import org.json.JSONObject
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

sealed class ImportResult {
    data class ReadyProfile(val profile: VpnProfileConfig) : ImportResult()
    data class OnlineCodeToken(val rawCode: String, val serverUrl: String, val expiresAt: Long) : ImportResult()
}

object ConfigImporter {

    private const val DEFAULT_DIST = "d16l6nb4do0zu4.cloudfront.net"
    private const val DEFAULT_BACKEND = "crashlyticsreports-pa.googleapis.com"
    private const val DEFAULT_PAYLOAD_TEMPLATE =
        "GET / HTTP/1.1[crlf]FoxNews.com;www.epicgames.com;us.shop.battle.net;unity3d.com;www.icloud.com;www.bing.com;www.samsung.com;store.nintendo.com.br;www.garena.com;n41-06-05.opera-mini.net[crlf]Host: {front}[crlf][crlf]" +
            "X / HTTP/1.1[crlf]FoxNews.com;www.epicgames.com;us.shop.battle.net;unity3d.com;www.icloud.com;www.bing.com;www.samsung.com;store.nintendo.com.br;www.garena.com;n41-06-05.opera-mini.net[crlf]Host: [host][crlf][crlf]" +
            "GET /tieme HTTP/1.1[crlf]Host: {distribution}[crlf]Backend: {backend}[crlf]Upgrade: websocket[crlf]Connection: Upgrade[crlf]User-agent:[ua][crlf][crlf]"

    fun parse(rawInput: String): ImportResult {
        val text = rawInput.trim()
        require(text.isNotEmpty()) { "Contenu ou code vide." }

        if (text.startsWith("ybvpn://online/")) {
            val b64 = text.removePrefix("ybvpn://online/")
            val jsonStr = decodeBase64Url(b64)
            val obj = JSONObject(jsonStr)
            val expiresAt = obj.optLong("expiresAt", 0L)
            if (expiresAt > 0L && expiresAt <= System.currentTimeMillis()) {
                throw IllegalArgumentException("Ce code online est expiré.")
            }
            return ImportResult.OnlineCodeToken(
                rawCode = text,
                serverUrl = obj.optString("serverUrl", ""),
                expiresAt = expiresAt
            )
        }

        if (text.startsWith("ybvpn://offline/")) {
            val b64 = text.removePrefix("ybvpn://offline/")
            val obj = JSONObject(decodeBase64Url(b64))
            val expiresAt = obj.optLong("expiresAt", 0L)
            if (expiresAt > 0L && expiresAt <= System.currentTimeMillis()) {
                throw IllegalArgumentException("Ce code offline est expiré (validité 4 jours dépassée).")
            }
            val sshhost = obj.optString("sshhost", "m.batch.com").ifBlank { "m.batch.com" }
            val sshuser = obj.optString("sshuser", "")
            val sshpass = obj.optString("sshpass", "")
            require(sshuser.isNotBlank() && sshpass.isNotBlank()) {
                "Code offline invalide : identifiants SSH/UDP manquants."
            }
            val hosts = mutableListOf<String>()
            val arr = obj.optJSONArray("fallbackHosts")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val v = arr.optString(i).trim()
                    if (v.isNotEmpty()) hosts.add(v)
                }
            }
            if (hosts.isEmpty()) {
                hosts.addAll(listOf(sshhost, "m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com").distinct())
            }
            val udpCfg = UdpTunnelConfig.fromJson(obj.optJSONObject("udpConfig"))
            val mode = obj.optString("protocolMode", "").ifBlank { udpCfg.protocolMode.ifBlank { "ssh_payload" } }
            val isUdpMode = mode == "udp_custom" || mode == "hysteria2" || mode == "hysteria1" || mode == "ssh_udp"
            val finalUdp = if (isUdpMode) udpCfg.copy(enabled = true, protocolMode = mode) else udpCfg.copy(enabled = false, protocolMode = "ssh_payload")
            val defaultPayload = if (mode == "udp_custom" || mode == "hysteria2" || mode == "hysteria1") "" else buildPayload(sshhost, DEFAULT_DIST, DEFAULT_BACKEND)
            return ImportResult.ReadyProfile(
                VpnProfileConfig(
                    id = "offline-${sshuser}-${System.currentTimeMillis()}",
                    label = obj.optString("label", sshuser),
                    sourceFormat = "ybvpn-offline",
                    sshhost = sshhost,
                    port = obj.optInt("port", 80),
                    sshuser = sshuser,
                    sshpass = sshpass,
                    front = obj.optString("front", sshhost),
                    distribution = obj.optString("distribution", DEFAULT_DIST),
                    backend = obj.optString("backend", DEFAULT_BACKEND),
                    payload = if (obj.has("payload")) obj.optString("payload", "") else defaultPayload,
                    fallbackHosts = hosts,
                    boost = SpeedBoostConfig.fromJson(obj.optJSONObject("boost")),
                    protocolMode = mode,
                    udpConfig = finalUdp,
                    expiresAt = expiresAt
                )
            )
        }

        if (text.startsWith("udpcustom://") || text.startsWith("hysteria2://") || text.startsWith("hysteria://")) {
            return ImportResult.ReadyProfile(parseUdpUri(text))
        }

        if (text.startsWith("darktunnel://")) {
            val b64 = text.removePrefix("darktunnel://")
            val decoded = String(Base64.decode(b64, Base64.DEFAULT), StandardCharsets.UTF_8)
            val root = JSONObject(decoded)
            val tunnel = root.optJSONObject("sshTunnelConfig") ?: JSONObject()
            val ssh = tunnel.optJSONObject("sshConfig") ?: JSONObject()
            val inj = tunnel.optJSONObject("injectConfig") ?: JSONObject()
            val sshhost = ssh.optString("host", "m.batch.com").ifBlank { "m.batch.com" }
            val sshuser = ssh.optString("username", "")
            val sshpass = ssh.optString("password", "")
            require(sshuser.isNotBlank() && sshpass.isNotBlank()) {
                "Fichier .dark invalide : identifiants SSH manquants."
            }
            val payload = inj.optString("payload", buildPayload(sshhost, DEFAULT_DIST, DEFAULT_BACKEND))
            val extracted = extractPayloadHints(payload)
            return ImportResult.ReadyProfile(
                VpnProfileConfig(
                    id = "dark-${sshuser}-${System.currentTimeMillis()}",
                    label = root.optString("name", sshuser),
                    sourceFormat = "dark",
                    sshhost = sshhost,
                    port = ssh.optInt("port", inj.optInt("proxyPort", 80)),
                    sshuser = sshuser,
                    sshpass = sshpass,
                    front = inj.optString("proxyHost", extracted.first ?: sshhost).ifBlank { sshhost },
                    distribution = extracted.second ?: DEFAULT_DIST,
                    backend = extracted.third ?: DEFAULT_BACKEND,
                    payload = payload,
                    expiresAt = System.currentTimeMillis() + 4L * 86_400_000L
                )
            )
        }

        if (text.startsWith("NPVO1")) {
            val jsonPart = text.removePrefix("NPVO1").trim()
            val root = JSONObject(jsonPart)
            val configs = root.optJSONArray("configs")
                ?: throw IllegalArgumentException("Fichier .npvs invalide : configs manquant.")
            val cfg = configs.getJSONObject(0)
            val sc = cfg.optJSONObject("sshConfig")
                ?: throw IllegalArgumentException("Fichier .npvs invalide : sshConfig manquant.")

            val sshhost = decodeNpvsField(sc.optString("sshHost")).ifBlank { "m.batch.com" }
            val sshuser = decodeNpvsField(sc.optString("sshUsername"))
            val sshpass = decodeNpvsField(sc.optString("sshPassword"))
            val payload = decodeNpvsField(sc.optString("payload"))
                .ifBlank { buildPayload(sshhost, DEFAULT_DIST, DEFAULT_BACKEND) }
            require(sshuser.isNotBlank() && sshpass.isNotBlank()) {
                "Fichier .npvs invalide : identifiants SSH manquants."
            }
            val extracted = extractPayloadHints(payload)
            return ImportResult.ReadyProfile(
                VpnProfileConfig(
                    id = "npvs-${sshuser}-${System.currentTimeMillis()}",
                    label = cfg.optString("name", decodeNpvsField(sc.optString("remarks")).ifBlank { sshuser }),
                    sourceFormat = "npvs",
                    sshhost = sshhost,
                    port = sc.optInt("sshPort", 80),
                    sshuser = sshuser,
                    sshpass = sshpass,
                    front = extracted.first ?: sshhost,
                    distribution = extracted.second ?: DEFAULT_DIST,
                    backend = extracted.third ?: DEFAULT_BACKEND,
                    payload = payload,
                    expiresAt = System.currentTimeMillis() + 4L * 86_400_000L
                )
            )
        }

        if (text.startsWith("wrg://")) {
            val b64 = text.removePrefix("wrg://")
            val obj = JSONObject(decodeBase64Url(b64))
            val wrg = WrgConfig.fromJson(obj)
                ?: throw IllegalArgumentException("URI wrg:// invalide ou incomplète.")
            val accName = obj.optString("name", "orange-wrg").ifBlank { "orange-wrg" }
            return ImportResult.ReadyProfile(
                VpnProfileConfig(
                    id = "wrg-${wrg.relayId}-${System.currentTimeMillis()}",
                    label = "Orange WRG · ${wrg.flag} ${wrg.displayName}",
                    sourceFormat = "wrg-uri",
                    sshhost = wrg.endpointHost,
                    port = wrg.endpointPort,
                    sshuser = accName,
                    sshpass = "wrg-wireguard-ws",
                    front = wrg.hostHeader,
                    distribution = wrg.endpointHost,
                    backend = wrg.wsPath,
                    payload = "",
                    fallbackHosts = listOf(wrg.endpointHost),
                    protocolMode = "wrg",
                    sni = wrg.hostHeader,
                    wrgConfig = wrg,
                    expiresAt = System.currentTimeMillis() + 4L * 86_400_000L
                )
            )
        }

        if (text.startsWith("{") && (text.contains("\"wgs\"") || text.contains("\"wg\"") || text.contains("\"WRG\""))) {
            val (servers, _) = CatalogParser.parseWrgBundle(text)
            val srv = servers.firstOrNull()
                ?: throw IllegalArgumentException("Configuration JSON WRG invalide : aucun relais valide.")
            val wrg = srv.wrg!!
            return ImportResult.ReadyProfile(
                VpnProfileConfig(
                    id = "wrg-json-${wrg.relayId}-${System.currentTimeMillis()}",
                    label = srv.name,
                    sourceFormat = "wrg-json",
                    sshhost = wrg.endpointHost,
                    port = wrg.endpointPort,
                    sshuser = srv.username.ifBlank { "orange-wrg" },
                    sshpass = "wrg-wireguard-ws",
                    front = wrg.hostHeader,
                    distribution = wrg.endpointHost,
                    backend = wrg.wsPath,
                    payload = "",
                    fallbackHosts = servers.flatMap { it.hosts }.distinct(),
                    protocolMode = "wrg",
                    sni = wrg.hostHeader,
                    wrgConfig = wrg,
                    expiresAt = System.currentTimeMillis() + 4L * 86_400_000L
                )
            )
        }

        if (text.startsWith("vless://", ignoreCase = true) ||
            text.startsWith("vmess://", ignoreCase = true) ||
            text.startsWith("trojan://", ignoreCase = true)
        ) {
            return ImportResult.ReadyProfile(parseXrayUriProfile(text))
        }

        if (text.startsWith("{") && text.contains("\"outbounds\"")) {
            return ImportResult.ReadyProfile(parseXrayJsonProfile(text))
        }

        throw IllegalArgumentException("Format non reconnu (.npvs, .dark, ybvpn://..., wrg://..., vless://, vmess://, trojan://, JSON Xray/WRG, udpcustom:// ou hysteria2:// attendu).")
    }

    private fun parseXrayUriProfile(uriStr: String): VpnProfileConfig {
        val scheme = uriStr.substringBefore("://").lowercase()
        val label = uriStr.substringAfter('#', "")
            .takeIf { it.isNotBlank() }
            ?.let { urlDecode(it) }
            ?: "Xray ${scheme.uppercase()}"
        val host = when (scheme) {
            "vmess" -> runCatching {
                val b64 = uriStr.removePrefix("vmess://").substringBefore('#').trim().replace('-', '+').replace('_', '/')
                val padded = b64.padEnd((b64.length + 3) / 4 * 4, '=')
                val obj = JSONObject(String(Base64.decode(padded, Base64.DEFAULT), StandardCharsets.UTF_8))
                obj.optString("add", "firebaseremoteconfig.googleapis.com")
            }.getOrDefault("firebaseremoteconfig.googleapis.com")
            else -> runCatching {
                java.net.URI(uriStr).host.orEmpty()
            }.getOrDefault("").ifBlank { "firebaseremoteconfig.googleapis.com" }
        }
        val port = runCatching { java.net.URI(uriStr).port }.getOrDefault(-1).let { if (it in 1..65535) it else 443 }
        val qStr = uriStr.substringAfter('?', "").substringBefore('#')
        val q = parseQueryParams(qStr)
        val wsHost = q["host"]?.ifBlank { host } ?: host
        val wsPath = q["path"]?.ifBlank { "/" } ?: "/"
        val sni = q["sni"]?.ifBlank { wsHost } ?: wsHost

        return VpnProfileConfig(
            id = "xray-${scheme}-${System.currentTimeMillis()}",
            label = label,
            sourceFormat = "xray-uri",
            sshhost = host,
            port = port,
            sshuser = scheme,
            sshpass = "xray-token",
            front = wsHost,
            distribution = wsHost,
            backend = wsPath,
            payload = "",
            fallbackHosts = listOf(host),
            protocolMode = "v2ray",
            sni = sni,
            useTls = (q["security"] ?: "tls").equals("tls", ignoreCase = true),
            v2rayUri = uriStr,
            expiresAt = System.currentTimeMillis() + 30L * 86_400_000L
        )
    }

    private fun parseXrayJsonProfile(rawJson: String): VpnProfileConfig {
        val root = JSONObject(rawJson)
        val outbounds = root.optJSONArray("outbounds")
            ?: throw IllegalArgumentException("JSON Xray invalide : outbounds manquant.")
        var proxyOutbound: JSONObject? = null
        for (i in 0 until outbounds.length()) {
            val o = outbounds.optJSONObject(i) ?: continue
            val proto = o.optString("protocol", "").lowercase()
            if (proto in setOf("vless", "vmess", "trojan")) {
                proxyOutbound = o
                break
            }
        }
        val ob = proxyOutbound ?: throw IllegalArgumentException("JSON Xray invalide : aucun outbound vless/vmess/trojan trouvé.")
        val vnextObj = ob.optJSONObject("settings")?.optJSONArray("vnext")?.optJSONObject(0)
            ?: ob.optJSONObject("settings")?.optJSONArray("servers")?.optJSONObject(0)
        val host = vnextObj?.optString("address", "").orEmpty().ifBlank { "firebaseremoteconfig.googleapis.com" }
        val port = vnextObj?.optInt("port", 443)?.coerceIn(1, 65535) ?: 443
        val stream = ob.optJSONObject("streamSettings")
        val wsObj = stream?.optJSONObject("wsSettings")
        val wsHost = wsObj?.optString("host", "").orEmpty()
            .ifBlank { wsObj?.optJSONObject("headers")?.optString("Host", "").orEmpty() }
            .ifBlank { host }
        val wsPath = wsObj?.optString("path", "/").orEmpty().ifBlank { "/" }
        val sni = stream?.optJSONObject("tlsSettings")?.optString("serverName", "").orEmpty().ifBlank { wsHost }
        val label = root.optString("remarks", "Xray VLESS WS").ifBlank { "Xray VLESS WS" }

        return VpnProfileConfig(
            id = "xray-json-${System.currentTimeMillis()}",
            label = label,
            sourceFormat = "xray-json",
            sshhost = host,
            port = port,
            sshuser = ob.optString("protocol", "vless"),
            sshpass = "xray-json",
            front = wsHost,
            distribution = wsHost,
            backend = wsPath,
            payload = "",
            fallbackHosts = listOf(host),
            protocolMode = "v2ray",
            sni = sni,
            useTls = stream?.optString("security", "tls").equals("tls", ignoreCase = true),
            v2rayUri = rawJson,
            expiresAt = System.currentTimeMillis() + 30L * 86_400_000L
        )
    }

    private fun parseUdpUri(text: String): VpnProfileConfig {
        val isHys2 = text.startsWith("hysteria2://")
        val isHys1 = text.startsWith("hysteria://")
        val body = when {
            isHys2 -> text.removePrefix("hysteria2://")
            isHys1 -> text.removePrefix("hysteria://")
            else -> text.removePrefix("udpcustom://")
        }
        val hashParts = body.split('#', limit = 2)
        val mainPart = hashParts[0]
        val label = if (hashParts.size > 1 && hashParts[1].isNotBlank()) urlDecode(hashParts[1]) else "Serveur UDP App"
        val queryParts = mainPart.split('?', limit = 2)
        val authorityAndPath = queryParts[0].split('/', limit = 2)[0]
        val params = parseQueryParams(if (queryParts.size > 1) queryParts[1] else "")

        val atIdx = authorityAndPath.lastIndexOf('@')
        val authPart = if (atIdx >= 0) authorityAndPath.substring(0, atIdx) else ""
        val hostPort = if (atIdx >= 0) authorityAndPath.substring(atIdx + 1) else authorityAndPath
        val colonIdx = hostPort.lastIndexOf(':')
        val host = (if (colonIdx >= 0) hostPort.substring(0, colonIdx) else hostPort).trim()
        val portChunk = if (colonIdx >= 0) hostPort.substring(colonIdx + 1) else if (isHys2 || isHys1) "443" else "41234"
        val portParts = portChunk.split(',', limit = 2)
        val udpPort = portParts[0].toIntOrNull()?.coerceIn(1, 65535) ?: if (isHys2 || isHys1) 443 else 41234
        val mport = params["mport"] ?: if (portParts.size > 1) portParts[1] else "20000-50000"

        val authColon = authPart.indexOf(':')
        val user = if (authColon >= 0) urlDecode(authPart.substring(0, authColon)) else urlDecode(params["user"] ?: "yb-udp")
        val pass = if (authColon >= 0) urlDecode(authPart.substring(authColon + 1)) else urlDecode(authPart.ifBlank { params["auth"] ?: "" })

        require(host.isNotBlank() && pass.isNotBlank()) { "URI UDP invalide : hôte ou mot de passe manquant." }

        val modeParam = params["mode"].orEmpty()
        val protocolMode = when {
            modeParam in setOf("udp_custom", "ssh_udp", "hysteria2", "hysteria1") -> modeParam
            isHys2 -> "hysteria2"
            isHys1 -> "hysteria1"
            else -> "udp_custom"
        }
        val obfsPass = params["obfs-password"] ?: params["obfsParam"] ?: ""
        val obfsType = if ((params["obfs"] ?: "none") != "none" || obfsPass.isNotBlank()) "salamander" else "none"
        val sshPort = params["sshport"]?.toIntOrNull()?.coerceIn(1, 65535) ?: 80

        val udpCfg = UdpTunnelConfig(
            enabled = true,
            protocolMode = protocolMode,
            udpPort = udpPort,
            portHopping = mport,
            obfsType = obfsType,
            obfsPassword = obfsPass,
            intervalSec = (params["interval"]?.toIntOrNull() ?: 15).coerceIn(1, 120),
            bufferKb = (params["buffer"]?.toIntOrNull() ?: 256).coerceIn(32, 4096),
            mtu = (params["mtu"]?.toIntOrNull() ?: 1400).coerceIn(512, 1500),
            upMbps = ((params["up"] ?: params["upmbps"])?.toIntOrNull() ?: 30).coerceIn(1, 1000),
            downMbps = ((params["down"] ?: params["downmbps"])?.toIntOrNull() ?: 100).coerceIn(1, 2000),
            badVpnPort = (params["badvpn"]?.toIntOrNull() ?: 7300).coerceIn(1, 65535),
            dnsUdpForward = params["dns"] != "0"
        )

        return VpnProfileConfig(
            id = "udp-${user}-${System.currentTimeMillis()}",
            label = label,
            sourceFormat = if (isHys2) "hysteria2" else if (isHys1) "hysteria1" else "udp-custom",
            sshhost = host,
            port = sshPort,
            sshuser = user,
            sshpass = pass,
            front = host,
            distribution = host,
            backend = DEFAULT_BACKEND,
            payload = "",
            fallbackHosts = listOf(host, "m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com").distinct(),
            protocolMode = protocolMode,
            udpConfig = udpCfg,
            expiresAt = System.currentTimeMillis() + 4L * 86_400_000L
        )
    }

    private fun parseQueryParams(query: String): Map<String, String> {
        if (query.isBlank()) return emptyMap()
        val map = mutableMapOf<String, String>()
        for (pair in query.split('&')) {
            val kv = pair.split('=', limit = 2)
            if (kv[0].isNotBlank()) {
                map[urlDecode(kv[0])] = if (kv.size > 1) urlDecode(kv[1]) else ""
            }
        }
        return map
    }

    private fun urlDecode(s: String): String =
        runCatching { URLDecoder.decode(s, "UTF-8") }.getOrDefault(s)

    private fun decodeNpvsField(value: String): String {
        val trimmed = value.trim()
        if (trimmed.startsWith("npvs1:")) {
            val raw = trimmed.removePrefix("npvs1:")
            return String(Base64.decode(raw, Base64.DEFAULT), StandardCharsets.UTF_8)
        }
        return trimmed
    }

    private fun decodeBase64Url(b64Url: String): String {
        val padded = b64Url.replace('-', '+').replace('_', '/').let {
            val rem = it.length % 4
            if (rem == 0) it else it + "=".repeat(4 - rem)
        }
        return String(Base64.decode(padded, Base64.DEFAULT), StandardCharsets.UTF_8)
    }

    private fun buildPayload(front: String, dist: String, backend: String): String =
        DEFAULT_PAYLOAD_TEMPLATE
            .replace("{front}", front)
            .replace("{distribution}", dist)
            .replace("{backend}", backend)

    private fun extractPayloadHints(payload: String): Triple<String?, String?, String?> {
        val front = Regex("Host:\\s*([^\\r\\n\\[]+)\\[crlf\\]\\[crlf\\]", RegexOption.IGNORE_CASE)
            .find(payload)?.groupValues?.getOrNull(1)?.trim()
        val dist = Regex("Host:\\s*([a-z0-9.-]+\\.cloudfront\\.net)", RegexOption.IGNORE_CASE)
            .find(payload)?.groupValues?.getOrNull(1)?.trim()
        val backend = Regex("Backend:\\s*([^\\r\\n\\[]+)", RegexOption.IGNORE_CASE)
            .find(payload)?.groupValues?.getOrNull(1)?.trim()
        return Triple(front, dist, backend)
    }
}
