package com.youngboy.vpn.network

import android.os.Build
import com.youngboy.vpn.model.AuthUserInfo
import com.youngboy.vpn.model.SmartServerNode
import com.youngboy.vpn.model.SpeedBoostConfig
import com.youngboy.vpn.model.TunnelStats
import com.youngboy.vpn.model.UdpTunnelConfig
import com.youngboy.vpn.model.VpnProfileConfig
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class ApiException(val code: Int, message: String) : Exception(message)

class ApiClient(private val baseUrlProvider: () -> String, private val tokenProvider: () -> String?) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    private fun cleanBaseUrl(): String =
        baseUrlProvider().trim().trimEnd('/')

    private fun buildRequest(path: String, method: String = "GET", body: JSONObject? = null): Request {
        val url = "${cleanBaseUrl()}$path"
        val builder = Request.Builder().url(url)
        val tok = tokenProvider()
        if (!tok.isNullOrBlank()) {
            builder.header("Authorization", "Bearer $tok")
        }
        val reqBody = body?.toString()?.toRequestBody(jsonMedia)
        when (method.uppercase()) {
            "POST" -> builder.post(reqBody ?: "{}".toRequestBody(jsonMedia))
            "PUT" -> builder.put(reqBody ?: "{}".toRequestBody(jsonMedia))
            "DELETE" -> builder.delete(reqBody)
            else -> builder.get()
        }
        return builder.build()
    }

    private fun executeJson(req: Request): JSONObject {
        client.newCall(req).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            val obj = runCatching { JSONObject(raw) }.getOrElse { JSONObject() }
            if (!resp.isSuccessful) {
                val msg = obj.optString("detail").ifBlank { obj.optString("error") }
                    .ifBlank { "Erreur serveur (${resp.code})" }
                throw ApiException(resp.code, msg)
            }
            return obj
        }
    }

    fun login(username: String, password: String): Pair<String, AuthUserInfo> {
        val body = JSONObject().apply {
            put("username", username.trim())
            put("password", password)
        }
        val obj = executeJson(buildRequest("/api/vpn/auth/login", "POST", body))
        val token = obj.getString("token")
        val u = obj.getJSONObject("user")
        val q = obj.optJSONObject("quota") ?: JSONObject()
        val info = AuthUserInfo(
            id = u.optInt("id"),
            username = u.optString("username"),
            role = u.optString("role", "public"),
            dailyUsed = q.optInt("dailyUsed", 0),
            dailyLimit = q.optInt("dailyLimit", 0),
            retentionDays = q.optInt("retentionDays", 4)
        )
        return token to info
    }

    fun fetchServers(forceBenchmark: Boolean = false): List<SmartServerNode> {
        val req = if (forceBenchmark) {
            buildRequest("/api/vpn/servers/benchmark", "POST")
        } else {
            buildRequest("/api/vpn/servers?refresh=0", "GET")
        }
        val obj = executeJson(req)
        val arr = obj.optJSONArray("servers") ?: return emptyList()
        val list = mutableListOf<SmartServerNode>()
        for (i in 0 until arr.length()) {
            val s = arr.getJSONObject(i)
            list.add(
                SmartServerNode(
                    key = s.optString("key"),
                    name = s.optString("name"),
                    city = s.optString("city"),
                    domain = s.optString("domain"),
                    port = s.optInt("port", 443),
                    available = s.optBoolean("available", false),
                    reachable = s.optBoolean("reachable", false),
                    latencyMs = if (s.isNull("latency_ms")) null else s.optDouble("latency_ms"),
                    jitterMs = if (s.isNull("jitter_ms")) null else s.optDouble("jitter_ms"),
                    stabilityPct = s.optDouble("stability_pct", 0.0),
                    mbps = if (s.isNull("mbps")) null else s.optDouble("mbps"),
                    speedScore = s.optDouble("speed_score", 0.0),
                    qualityLabel = s.optString("quality_label", "Moyen"),
                    recommended = s.optBoolean("recommended", false),
                    selectionReason = s.optString("selection_reason", "")
                )
            )
        }
        return list
    }

    fun fetchProfiles(): List<VpnProfileConfig> {
        val obj = executeJson(buildRequest("/api/vpn/profiles", "GET"))
        val result = mutableListOf<VpnProfileConfig>()
        val profilesArr = obj.optJSONArray("profiles")
        if (profilesArr != null) {
            for (i in 0 until profilesArr.length()) {
                val p = profilesArr.getJSONObject(i)
                val parsed = VpnProfileConfig.fromJson(p)
                result.add(
                    parsed.copy(
                        sourceFormat = "api",
                        protocolMode = "ssh_payload",
                        udpConfig = parsed.udpConfig.copy(enabled = false, protocolMode = "ssh_payload")
                    )
                )
            }
        }
        val accountsArr = obj.optJSONArray("accounts")
        if (accountsArr != null) {
            val existingUsers = result.map { it.sshuser }.toHashSet()
            for (i in 0 until accountsArr.length()) {
                val a = accountsArr.getJSONObject(i)
                val fullUser = a.optString("full_username")
                val pass = a.optString("password")
                val dist = a.optString("server_address", "d16l6nb4do0zu4.cloudfront.net")
                val payload = a.optString("ssh_payload")
                if (fullUser.isNotBlank() && pass.isNotBlank() && !existingUsers.contains(fullUser)) {
                    result.add(
                        VpnProfileConfig(
                            id = "acc-${a.optInt("id")}",
                            label = "$fullUser (${a.optString("server_name", "Danael")})",
                            sourceFormat = "api",
                            sshhost = "m.batch.com",
                            port = 80,
                            sshuser = fullUser,
                            sshpass = pass,
                            front = "m.batch.com",
                            distribution = dist,
                            backend = "crashlyticsreports-pa.googleapis.com",
                            payload = payload,
                            boost = SpeedBoostConfig(),
                            protocolMode = "ssh_payload",
                            udpConfig = UdpTunnelConfig(
                                enabled = false,
                                protocolMode = "ssh_payload"
                            ),
                            expiresAt = a.optLong("expires_at_ms", System.currentTimeMillis() + 4L * 86_400_000L)
                        )
                    )
                }
            }
        }
        val udpArr = obj.optJSONArray("udpServers")
        if (udpArr != null) {
            for (i in 0 until udpArr.length()) {
                val u = udpArr.getJSONObject(i)
                val parsed = VpnProfileConfig.fromJson(u)
                val uMode = parsed.protocolMode.ifBlank { "udp_custom" }
                if (parsed.sshuser.isNotBlank() && parsed.sshpass.isNotBlank()) {
                    result.add(
                        parsed.copy(
                            id = "udp-srv-${u.optString("id", i.toString())}",
                            sourceFormat = "api",
                            protocolMode = uMode,
                            payload = "",
                            udpConfig = parsed.udpConfig.copy(enabled = true, protocolMode = uMode)
                        )
                    )
                }
            }
        }
        return result
    }

    fun saveCustomServer(profile: VpnProfileConfig): JSONObject {
        val body = JSONObject().apply {
            put("name", profile.label)
            put("serverHost", profile.sshhost)
            put("sshPort", profile.port)
            put("username", profile.sshuser)
            put("password", profile.sshpass)
            put("protocolMode", profile.protocolMode)
            put("udpPort", profile.udpConfig.udpPort)
            put("portHopping", profile.udpConfig.portHopping)
            put("obfsType", profile.udpConfig.obfsType)
            put("obfsPassword", profile.udpConfig.obfsPassword)
            put("intervalSec", profile.udpConfig.intervalSec)
            put("bufferKb", profile.udpConfig.bufferKb)
            put("mtu", profile.udpConfig.mtu)
            put("upMbps", profile.udpConfig.upMbps)
            put("downMbps", profile.udpConfig.downMbps)
            put("badVpnPort", profile.udpConfig.badVpnPort)
            put("dnsUdpForward", profile.udpConfig.dnsUdpForward)
        }
        return executeJson(buildRequest("/api/vpn/custom-server", "POST", body))
    }

    fun resolveOnlineCode(rawCode: String): VpnProfileConfig {
        val body = JSONObject().apply { put("code", rawCode.trim()) }
        val obj = executeJson(buildRequest("/api/vpn/codes/resolve", "POST", body))
        val cfg = obj.getJSONObject("config")
        return VpnProfileConfig.fromJson(cfg).copy(
            id = "online-${cfg.optString("id", System.currentTimeMillis().toString())}",
            sourceFormat = "ybvpn-online",
            onlineCode = rawCode.trim()
        )
    }

    fun sendTelemetryHeartbeat(sessionId: String, profile: VpnProfileConfig, stats: TunnelStats) {
        if (tokenProvider().isNullOrBlank() || cleanBaseUrl().isBlank()) return
        val statusStr = when (stats.state) {
            com.youngboy.vpn.model.TunnelState.CONNECTED -> "connected"
            com.youngboy.vpn.model.TunnelState.RECONNECTING,
            com.youngboy.vpn.model.TunnelState.CONNECTING -> "reconnecting"
            else -> "disconnected"
        }
        val body = JSONObject().apply {
            put("sessionId", sessionId)
            put("platform", "android")
            put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
            put("appVersion", "2.0.0")
            put("serverKey", profile.id)
            put("serverName", stats.activeServerName)
            put("sshHost", stats.activeSshHost)
            put("sshUsername", profile.sshuser)
            put("protocolMode", profile.protocolMode)
            put("status", statusStr)
            if (stats.pingMs != null) put("pingMs", stats.pingMs)
            put("downloadMbps", stats.downloadMbps)
            put("uploadMbps", stats.uploadMbps)
            put("rxBytes", stats.rxBytes)
            put("txBytes", stats.txBytes)
            put("failoverCount", stats.failoverCount)
            put("boostEnabled", profile.boost.enabled)
            put("connectedAt", stats.connectedAtMs)
        }
        executeJson(buildRequest("/api/vpn/connect-telemetry", "POST", body))
    }

    fun fetchCatalogRawJson(): String {
        val obj = executeJson(buildRequest("/api/mobile/catalog", "GET"))
        val raw = obj.optJSONObject("rawCatalog") ?: obj
        return raw.toString()
    }

    fun testCatalogServer(serverIndex: Int, tweakIndex: Int = -1): JSONObject {
        val body = JSONObject().apply {
            put("serverIndex", serverIndex)
            if (tweakIndex >= 0) put("tweakIndex", tweakIndex)
        }
        return executeJson(buildRequest("/api/mobile/test-server", "POST", body))
    }
}
