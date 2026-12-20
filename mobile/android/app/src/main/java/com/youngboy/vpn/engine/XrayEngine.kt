package com.youngboy.vpn.engine

import com.youngboy.vpn.model.VpnProfileConfig
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * Constructeur pur-Kotlin de configuration Xray-core JSON depuis vless://, vmess://, trojan:// ou JSON brut.
 */
object XrayConfigBuilder {

    fun buildConfigJson(profile: VpnProfileConfig, socksPort: Int = 10808): String {
        val raw = profile.v2rayUri.trim()
        if (raw.startsWith("{")) {
            val root = JSONObject(raw)
            // Normalize inbound to local SOCKS5 if not already configured for our port
            val inbounds = JSONArray().put(buildSocksInbound(socksPort))
            root.put("inbounds", inbounds)
            return root.toString(2)
        }

        val outbound = when {
            raw.startsWith("vless://", ignoreCase = true) -> parseVlessOutbound(raw)
            raw.startsWith("trojan://", ignoreCase = true) -> parseTrojanOutbound(raw)
            raw.startsWith("vmess://", ignoreCase = true) -> parseVmessOutbound(raw)
            else -> buildDefaultVlessFromProfile(profile)
        }

        val config = JSONObject().apply {
            put("log", JSONObject().put("loglevel", "warning"))
            put("inbounds", JSONArray().put(buildSocksInbound(socksPort)))
            put(
                "outbounds",
                JSONArray()
                    .put(outbound)
                    .put(JSONObject().put("protocol", "freedom").put("tag", "direct"))
            )
        }
        return config.toString(2)
    }

    private fun buildSocksInbound(socksPort: Int): JSONObject = JSONObject().apply {
        put("tag", "socks-in")
        put("port", socksPort.coerceIn(1, 65535))
        put("listen", "127.0.0.1")
        put("protocol", "socks")
        put("settings", JSONObject().apply {
            put("auth", "noauth")
            put("udp", true)
        })
        put("sniffing", JSONObject().apply {
            put("enabled", true)
            put("destOverride", JSONArray().put("http").put("tls"))
        })
    }

    private fun parseQueryParams(query: String?): Map<String, String> {
        if (query.isNullOrBlank()) return emptyMap()
        return query.split('&').mapNotNull { pair ->
            val idx = pair.indexOf('=')
            if (idx <= 0) null else {
                val k = URLDecoder.decode(pair.substring(0, idx), "UTF-8").lowercase()
                val v = URLDecoder.decode(pair.substring(idx + 1), "UTF-8")
                k to v
            }
        }.toMap()
    }

    private fun parseVlessOutbound(uriStr: String): JSONObject {
        val uri = URI(uriStr)
        val uuid = uri.userInfo.orEmpty()
        val host = uri.host.orEmpty()
        val port = if (uri.port > 0) uri.port else 443
        val q = parseQueryParams(uri.rawQuery)
        val network = q["type"]?.ifBlank { "ws" } ?: "ws"
        val security = q["security"]?.ifBlank { "tls" } ?: "tls"
        val wsHost = q["host"]?.ifBlank { host } ?: host
        val path = q["path"]?.ifBlank { "/" } ?: "/"
        val sni = q["sni"]?.ifBlank { wsHost } ?: wsHost
        val fp = q["fp"]?.ifBlank { "chrome" } ?: "chrome"
        val allowInsecure = q["allowinsecure"] == "1" || q["insecure"] == "1"

        return JSONObject().apply {
            put("tag", "proxy")
            put("protocol", "vless")
            put("settings", JSONObject().put("vnext", JSONArray().put(JSONObject().apply {
                put("address", host)
                put("port", port)
                put("users", JSONArray().put(JSONObject().apply {
                    put("id", uuid)
                    put("encryption", q["encryption"] ?: "none")
                }))
            })))
            put("streamSettings", buildStreamSettings(network, security, wsHost, path, sni, fp, allowInsecure))
        }
    }

    private fun parseTrojanOutbound(uriStr: String): JSONObject {
        val uri = URI(uriStr)
        val pass = uri.userInfo.orEmpty()
        val host = uri.host.orEmpty()
        val port = if (uri.port > 0) uri.port else 443
        val q = parseQueryParams(uri.rawQuery)
        val network = q["type"]?.ifBlank { "ws" } ?: "ws"
        val security = q["security"]?.ifBlank { "tls" } ?: "tls"
        val wsHost = q["host"]?.ifBlank { host } ?: host
        val path = q["path"]?.ifBlank { "/" } ?: "/"
        val sni = q["sni"]?.ifBlank { wsHost } ?: wsHost
        val fp = q["fp"]?.ifBlank { "chrome" } ?: "chrome"
        val allowInsecure = q["allowinsecure"] == "1" || q["insecure"] == "1"

        return JSONObject().apply {
            put("tag", "proxy")
            put("protocol", "trojan")
            put("settings", JSONObject().put("servers", JSONArray().put(JSONObject().apply {
                put("address", host)
                put("port", port)
                put("password", pass)
            })))
            put("streamSettings", buildStreamSettings(network, security, wsHost, path, sni, fp, allowInsecure))
        }
    }

    private fun parseVmessOutbound(uriStr: String): JSONObject {
        val b64 = uriStr.removePrefix("vmess://").trim().replace('-', '+').replace('_', '/')
        val padded = b64.padEnd((b64.length + 3) / 4 * 4, '=')
        val decoded = String(java.util.Base64.getDecoder().decode(padded), StandardCharsets.UTF_8)
        val j = JSONObject(decoded)
        val add = j.optString("add")
        val port = j.optInt("port", 443)
        val id = j.optString("id")
        val net = j.optString("net", "ws").ifBlank { "ws" }
        val tls = j.optString("tls", "tls").ifBlank { "none" }
        val wsHost = j.optString("host", add).ifBlank { add }
        val path = j.optString("path", "/").ifBlank { "/" }
        val sni = j.optString("sni", wsHost).ifBlank { wsHost }

        return JSONObject().apply {
            put("tag", "proxy")
            put("protocol", "vmess")
            put("settings", JSONObject().put("vnext", JSONArray().put(JSONObject().apply {
                put("address", add)
                put("port", port)
                put("users", JSONArray().put(JSONObject().apply {
                    put("id", id)
                    put("alterId", j.optInt("aid", 0))
                    put("security", j.optString("scy", "auto"))
                }))
            })))
            put("streamSettings", buildStreamSettings(net, tls, wsHost, path, sni, "chrome", false))
        }
    }

    private fun buildDefaultVlessFromProfile(profile: VpnProfileConfig): JSONObject {
        val host = profile.sshhost.ifBlank { profile.distribution }
        val sni = profile.sni.ifBlank { host }
        return JSONObject().apply {
            put("tag", "proxy")
            put("protocol", "vless")
            put("settings", JSONObject().put("vnext", JSONArray().put(JSONObject().apply {
                put("address", host)
                put("port", profile.port.coerceIn(1, 65535))
                put("users", JSONArray().put(JSONObject().apply {
                    put("id", profile.sshuser)
                    put("encryption", "none")
                }))
            })))
            put("streamSettings", buildStreamSettings("ws", "tls", host, "/", sni, "chrome", true))
        }
    }

    private fun buildStreamSettings(
        network: String,
        security: String,
        wsHost: String,
        path: String,
        sni: String,
        fp: String,
        allowInsecure: Boolean
    ): JSONObject = JSONObject().apply {
        put("network", network)
        put("security", security)
        if (security.equals("tls", ignoreCase = true)) {
            put("tlsSettings", JSONObject().apply {
                put("serverName", sni)
                put("allowInsecure", allowInsecure)
                put("fingerprint", fp)
            })
        }
        if (network.equals("ws", ignoreCase = true)) {
            put("wsSettings", JSONObject().apply {
                put("host", wsHost)
                put("path", path)
                put("headers", JSONObject().put("Host", wsHost))
            })
        } else if (network.equals("grpc", ignoreCase = true)) {
            put("grpcSettings", JSONObject().put("serviceName", path.trimStart('/')))
        }
    }
}

/**
 * Lanceur natif Xray-core (libxray.so) ouvrant un proxy SOCKS5 local sur 127.0.0.1:10808.
 */
class XrayEngine(
    private val filesDir: File,
    private val nativeLibDir: String,
    private val onLog: (String) -> Unit
) {
    private var process: Process? = null
    private val active = AtomicBoolean(false)

    fun isRunning(): Boolean = active.get() && (process?.isAlive == true)

    fun start(profile: VpnProfileConfig, socksPort: Int = 10808, timeoutMs: Long = 7_000L) {
        stop()
        val bin = File(nativeLibDir, "libxray.so")
        require(bin.exists()) { "Binaire V2Ray/Xray natif (libxray.so) introuvable." }

        val workDir = File(filesDir, "xray_run").apply { mkdirs() }
        val cfgJson = XrayConfigBuilder.buildConfigJson(profile, socksPort)
        val cfgFile = File(workDir, "config.json").apply { writeText(cfgJson) }
        active.set(true)

        val pb = ProcessBuilder(bin.absolutePath, "run", "-c", cfgFile.absolutePath)
        pb.redirectErrorStream(true)
        onLog("Démarrage Xray-core -> SOCKS5 127.0.0.1:$socksPort")
        val proc = pb.start()
        process = proc

        thread(isDaemon = true, name = "yb-xray-log") {
            runCatching {
                BufferedReader(InputStreamReader(proc.inputStream)).useLines { lines ->
                    lines.forEach { line ->
                        if (line.isNotBlank()) onLog("xray: $line")
                    }
                }
            }
        }

        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline && proc.isAlive) {
            val open = runCatching {
                Socket().use { s ->
                    s.connect(InetSocketAddress("127.0.0.1", socksPort), 350)
                }
                true
            }.getOrDefault(false)
            if (open) {
                onLog("Xray-core actif sur 127.0.0.1:$socksPort")
                return
            }
            Thread.sleep(180)
        }

        stop()
        throw IllegalStateException("Xray-core n'a pas ouvert le proxy SOCKS5 127.0.0.1:$socksPort.")
    }

    fun stop() {
        active.set(false)
        runCatching { process?.destroy() }
        process = null
    }
}
