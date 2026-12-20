package com.youngboy.vpn.parser

import com.youngboy.vpn.model.HysteriaConfig
import com.youngboy.vpn.model.VpnProfileConfig
import org.json.JSONObject
import java.net.URLDecoder

/**
 * Import des configurations UDP Hysteria :
 *  - URI Hysteria 2 : hysteria2://auth@hôte:20000-50000/?sni=…&obfs=salamander&obfs-password=…&insecure=1&mport=…#nom
 *    (aussi hy2://)
 *  - URI Hysteria 1 : hysteria://hôte:port?auth=…&peer=…&insecure=1&upmbps=…&downmbps=…&alpn=…&obfs=xplus&obfsParam=…#nom
 *  - fichier JSON (client v1 ou v2) ou YAML simple (client v2)
 *
 * Le port peut être une plage « début-fin » (saut de ports) ou une liste « 443,20000-30000 ».
 */
object HysteriaImporter {

    fun matches(text: String): Boolean {
        val t = text.trimStart()
        val lower = t.lowercase()
        if (lower.startsWith("hysteria2://") || lower.startsWith("hy2://") || lower.startsWith("hysteria://")) return true
        if (t.startsWith("{")) {
            return runCatching {
                val o = JSONObject(t)
                o.has("server") && !o.has("sshTunnelConfig")
            }.getOrDefault(false)
        }
        return Regex("(?m)^server:\\s*\\S").containsMatchIn(t)
    }

    fun parse(raw: String): VpnProfileConfig {
        val text = raw.trim()
        val lower = text.lowercase()
        val (cfg, name) = when {
            lower.startsWith("hysteria2://") || lower.startsWith("hy2://") -> parseUri(text, version = 2)
            lower.startsWith("hysteria://") -> parseUri(text, version = 1)
            text.startsWith("{") -> parseStructured(JSONObject(text))
            else -> parseStructured(yamlToJson(text))
        }
        require(cfg.server.isNotBlank()) { "Configuration Hysteria invalide : serveur manquant." }
        require(cfg.auth.isNotBlank() || cfg.version == 1) { "Configuration Hysteria invalide : mot de passe (auth) manquant." }
        return VpnProfileConfig(
            id = "hy${cfg.version}-${cfg.server}-${System.currentTimeMillis()}",
            label = name.ifBlank { cfg.server },
            sourceFormat = "hysteria${cfg.version}",
            sshhost = cfg.server,
            port = cfg.firstPort,
            sshuser = "",
            sshpass = "",
            front = cfg.server,
            distribution = "",
            backend = "",
            payload = "",
            fallbackHosts = listOf(cfg.server),
            expiresAt = 0L,
            hysteria = cfg
        )
    }

    // ───────────────────────── URI ─────────────────────────

    private fun parseUri(text: String, version: Int): Pair<HysteriaConfig, String> {
        var rest = text.substring(text.indexOf("://") + 3)
        var name = ""
        rest.indexOf('#').let { i ->
            if (i >= 0) { name = urlDecode(rest.substring(i + 1)); rest = rest.substring(0, i) }
        }
        var query = ""
        rest.indexOf('?').let { i ->
            if (i >= 0) { query = rest.substring(i + 1); rest = rest.substring(0, i) }
        }
        val slash = rest.indexOf('/')
        var authority = if (slash >= 0) rest.substring(0, slash) else rest
        var userInfo = ""
        val at = authority.lastIndexOf('@')
        if (at >= 0) { userInfo = urlDecode(authority.substring(0, at)); authority = authority.substring(at + 1) }

        val (host, ports) = splitHostPorts(authority)
        val q = parseQuery(query)

        var spec = ports.ifBlank { "443" }
        q["mport"]?.takeIf { it.isNotBlank() }?.let { spec = "$spec,$it" }
        spec = HysteriaConfig.normalizePortSpec(spec)

        val cfg = if (version == 2) {
            HysteriaConfig(
                version = 2,
                server = host,
                portSpec = spec,
                auth = userInfo.ifBlank { q["auth"].orEmpty() },
                obfsType = q["obfs"].orEmpty(),
                obfsPassword = q["obfs-password"].orEmpty(),
                sni = q["sni"].orEmpty(),
                insecure = q["insecure"].isTrue(),
                pinSha256 = q["pinSHA256"].orEmpty(),
                upMbps = q["upmbps"]?.toIntOrNull() ?: 0,
                downMbps = q["downmbps"]?.toIntOrNull() ?: 0
            )
        } else {
            HysteriaConfig(
                version = 1,
                server = host,
                portSpec = spec,
                auth = q["auth"].orEmpty().ifBlank { userInfo },
                obfsType = if (q["obfs"].isNullOrBlank()) "" else "xplus",
                obfsPassword = q["obfsParam"].orEmpty(),
                sni = q["peer"].orEmpty(),
                insecure = q["insecure"].isTrue(),
                upMbps = q["upmbps"]?.toIntOrNull() ?: 0,
                downMbps = q["downmbps"]?.toIntOrNull() ?: 0,
                alpn = q["alpn"].orEmpty()
            )
        }
        return cfg to name
    }

    private fun splitHostPorts(authority: String): Pair<String, String> {
        if (authority.startsWith("[")) {
            val end = authority.indexOf(']')
            require(end > 0) { "Adresse IPv6 invalide." }
            val host = authority.substring(1, end)
            val after = authority.substring(end + 1)
            return host to after.removePrefix(":")
        }
        val i = authority.lastIndexOf(':')
        return if (i < 0) authority to "" else authority.substring(0, i) to authority.substring(i + 1)
    }

    private fun parseQuery(query: String): Map<String, String> =
        query.split('&').filter { it.isNotEmpty() }.associate {
            val k = it.substringBefore('=')
            val v = if (it.contains('=')) it.substringAfter('=') else ""
            urlDecode(k) to urlDecode(v)
        }

    private fun urlDecode(s: String): String =
        runCatching { URLDecoder.decode(s.replace("+", "%2B"), "UTF-8") }.getOrDefault(s)

    private fun String?.isTrue(): Boolean = this == "1" || this.equals("true", ignoreCase = true)

    // ──────────────────── JSON / YAML ────────────────────

    private fun parseStructured(o: JSONObject): Pair<HysteriaConfig, String> {
        val serverField = o.optString("server", "").trim()
        require(serverField.isNotEmpty()) { "Champ « server » manquant." }
        val (host, ports) = splitHostPorts(serverField)
        val spec = HysteriaConfig.normalizePortSpec(ports.ifBlank { "443" })
        val name = o.optString("name", o.optString("remarks", ""))

        val isV1 = o.has("auth_str") || o.has("up_mbps") || o.has("down_mbps") || o.has("protocol") ||
            o.opt("obfs") is String
        if (isV1) {
            return HysteriaConfig(
                version = 1,
                server = host,
                portSpec = spec,
                auth = o.optString("auth_str", o.optString("auth", "")),
                obfsType = if (o.optString("obfs", "").isBlank()) "" else "xplus",
                obfsPassword = o.optString("obfs", ""),
                sni = o.optString("server_name", ""),
                insecure = o.optBoolean("insecure", false),
                upMbps = o.optInt("up_mbps", 0),
                downMbps = o.optInt("down_mbps", 0),
                alpn = o.optString("alpn", "")
            ) to name
        }

        val tls = o.optJSONObject("tls")
        val obfs = o.optJSONObject("obfs")
        val bw = o.optJSONObject("bandwidth")
        val udp = o.optJSONObject("transport")?.optJSONObject("udp")
        return HysteriaConfig(
            version = 2,
            server = host,
            portSpec = spec,
            auth = o.optString("auth", ""),
            obfsType = obfs?.optString("type", "").orEmpty(),
            obfsPassword = obfs?.optJSONObject("salamander")?.optString("password", "").orEmpty(),
            sni = tls?.optString("sni", "").orEmpty(),
            insecure = tls?.optBoolean("insecure", false) ?: false,
            pinSha256 = tls?.optString("pinSHA256", "").orEmpty(),
            upMbps = parseMbps(bw?.optString("up", "").orEmpty()),
            downMbps = parseMbps(bw?.optString("down", "").orEmpty()),
            hopIntervalSec = parseSeconds(udp?.optString("hopInterval", "").orEmpty()) ?: 30
        ) to name
    }

    private fun parseMbps(v: String): Int {
        val m = Regex("([0-9]+(?:\\.[0-9]+)?)\\s*([a-zA-Z]*)").find(v.trim()) ?: return 0
        val n = m.groupValues[1].toDoubleOrNull() ?: return 0
        return when (m.groupValues[2].lowercase()) {
            "gbps", "g" -> (n * 1000).toInt()
            "kbps", "k" -> (n / 1000).toInt()
            else -> n.toInt()
        }
    }

    private fun parseSeconds(v: String): Int? =
        Regex("([0-9]+)").find(v)?.groupValues?.get(1)?.toIntOrNull()

    /** Mini lecteur YAML (clés imbriquées « clé: valeur »), suffisant pour un client.yaml Hysteria 2. */
    private fun yamlToJson(text: String): JSONObject {
        val root = JSONObject()
        val stack = mutableListOf<Pair<Int, JSONObject>>(-1 to root)
        for (raw in text.lines()) {
            val line0 = raw.substringBefore(" #")
            if (line0.isBlank() || line0.trimStart().startsWith("#")) continue
            val indent = line0.length - line0.trimStart().length
            val line = line0.trim()
            val idx = line.indexOf(':')
            if (idx <= 0) continue
            val key = line.substring(0, idx).trim()
            val value = line.substring(idx + 1).trim()
            while (stack.size > 1 && stack.last().first >= indent) stack.removeAt(stack.size - 1)
            val parent = stack.last().second
            if (value.isEmpty()) {
                val child = JSONObject()
                parent.put(key, child)
                stack.add(indent to child)
            } else {
                val v = value.trim('"', '\'')
                when (v.lowercase()) {
                    "true" -> parent.put(key, true)
                    "false" -> parent.put(key, false)
                    else -> parent.put(key, v)
                }
            }
        }
        return root
    }
}
