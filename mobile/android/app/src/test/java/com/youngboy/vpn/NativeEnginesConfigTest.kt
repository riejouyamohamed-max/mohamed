package com.youngboy.vpn

import com.youngboy.vpn.engine.Hysteria2ConfigBuilder
import com.youngboy.vpn.engine.OpenVpnConfigPatcher
import com.youngboy.vpn.engine.SmartServerSelector
import com.youngboy.vpn.engine.WgGoEngine
import com.youngboy.vpn.engine.XrayConfigBuilder
import com.youngboy.vpn.model.CatalogPayloadResolver
import com.youngboy.vpn.model.VpnProtocolType
import com.youngboy.vpn.model.WrgConfig
import com.youngboy.vpn.parser.CatalogParser
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class NativeEnginesConfigTest {

    private fun loadBundledCatalog(): String {
        val candidates = listOf(
            File("src/main/assets/server-vpn-hana-pro-vpn-decoded.json"),
            File("app/src/main/assets/server-vpn-hana-pro-vpn-decoded.json"),
            File("../../config/server-vpn-hana-pro-vpn-decoded.json")
        )
        val file = candidates.firstOrNull { it.exists() }
            ?: error("Catalogue JSON introuvable")
        return file.readText(Charsets.UTF_8)
    }

    @Test
    fun buildsValidXrayConfigFromCameroonOrangeVlessTweak() {
        val parsed = CatalogParser.parse(loadBundledCatalog())
        val v2Server = parsed.servers.first { it.protocol == VpnProtocolType.V2RAY }
        val orangeTweak = parsed.tweaks.first {
            it.isCameroon && it.name.contains("Orange", ignoreCase = true) && it.v2rayJson.startsWith("vless://")
        }

        val profile = CatalogPayloadResolver.buildExecutionProfile(v2Server, orangeTweak)
        val xrayJsonStr = XrayConfigBuilder.buildConfigJson(profile, socksPort = 10808)
        val root = JSONObject(xrayJsonStr)

        val inbound = root.getJSONArray("inbounds").getJSONObject(0)
        assertEquals(10808, inbound.getInt("port"))
        assertEquals("socks", inbound.getString("protocol"))
        assertTrue(inbound.getJSONObject("settings").getBoolean("udp"))

        val outbound = root.getJSONArray("outbounds").getJSONObject(0)
        assertEquals("vless", outbound.getString("protocol"))
        val vnext = outbound.getJSONObject("settings").getJSONArray("vnext").getJSONObject(0)
        assertEquals("firebaselogging-pa.googleapis.com", vnext.getString("address"))
        assertEquals(443, vnext.getInt("port"))

        val stream = outbound.getJSONObject("streamSettings")
        assertEquals("ws", stream.getString("network"))
        assertEquals("tls", stream.getString("security"))
        assertEquals("crashlyticsreports-pa.googleapis.com", stream.getJSONObject("tlsSettings").getString("serverName"))
    }

    @Test
    fun buildsValidXrayConfigFromCatalogV2rayServerWithoutTweakUri() {
        val parsed = CatalogParser.parse(loadBundledCatalog())
        val v2Server = parsed.servers.first { it.protocol == VpnProtocolType.V2RAY && it.v2ray?.uuid?.isNotBlank() == true }
        val profile = CatalogPayloadResolver.buildExecutionProfile(v2Server, null)

        assertTrue(profile.v2rayUri.startsWith("vless://"))
        val xrayJsonStr = XrayConfigBuilder.buildConfigJson(profile, socksPort = 10808)
        val root = JSONObject(xrayJsonStr)
        val outbound = root.getJSONArray("outbounds").getJSONObject(0)
        assertEquals("vless", outbound.getString("protocol"))
        val vnext = outbound.getJSONObject("settings").getJSONArray("vnext").getJSONObject(0)
        assertEquals(v2Server.primaryHost, vnext.getString("address"))
    }

    @Test
    fun preparesOpenVpnConfigWithDataCiphersNoneAndBridgePort() {
        val parsed = CatalogParser.parse(loadBundledCatalog())
        val masterOvpn = parsed.servers.first {
            it.protocol == VpnProtocolType.OVPN && it.name.contains("MASTER", ignoreCase = true)
        }
        val prepared = OpenVpnConfigPatcher.prepareConfig(
            rawOvpn = masterOvpn.openVpnCertificate,
            localBridgePort = 45123,
            authFilePath = "/data/user/0/com.youngboy.vpn/files/ovpn_run/auth.txt",
            hasCredentials = true
        )
        assertTrue(prepared.contains("remote 127.0.0.1 45123"))
        assertTrue(prepared.contains("proto tcp-client"))
        assertTrue(prepared.contains("nobind"))
        assertTrue(prepared.contains("tls-cipher DEFAULT:@SECLEVEL=0"))
        assertTrue(prepared.contains("auth-user-pass /data/user/0/com.youngboy.vpn/files/ovpn_run/auth.txt"))
        assertTrue(prepared.contains("data-ciphers AES-256-GCM:AES-128-GCM:CHACHA20-POLY1305:none"))
        assertTrue(prepared.contains("ifconfig-noexec"))
        assertTrue(prepared.contains("route-noexec"))
        assertFalse(prepared.contains("remote X.X.X.X"))
        assertFalse(prepared.lines().any { it.trim().startsWith("port ") })

        val autoCloudFrontOvpn = SmartServerSelector.pickBestCatalogServer(
            servers = parsed.servers,
            preferredProtocol = VpnProtocolType.OVPN,
            preferCloudFront = true
        )
        assertEquals("MASTER SERVER - 1", autoCloudFrontOvpn?.name)

        assertEquals(24, OpenVpnConfigPatcher.netmaskToPrefixLength("255.255.255.0"))
        assertEquals(32, OpenVpnConfigPatcher.netmaskToPrefixLength("10.8.0.5"))
    }

    @Test
    fun buildsValidWrgWireGuardUapiConfig() {
        val wrg = WrgConfig(
            relayId = 1,
            label = "cloudfront",
            displayName = "Allemagne",
            privateKey = "MAlJu62At/1eJiFGQNeizghIjaNNdJXN2FVwWmP0aEU=",
            address = "10.66.48.6/32",
            serverPublicKey = "9UWQGRnhJB5uQsdeBAj3UeSqSj/DIqZV//WG8jVQmUQ=",
            endpointHost = "99.86.91.72",
            endpointPort = 80,
            wsPath = "/wg",
            hostHeader = "edge1.marveltechs.com"
        )
        val uapi = WgGoEngine.buildUapiConfig(wrg, 54321)
        assertTrue(uapi.contains("private_key="))
        assertTrue(uapi.contains("public_key="))
        assertTrue(uapi.contains("endpoint=127.0.0.1:54321"))
        assertTrue(uapi.contains("allowed_ip=0.0.0.0/0"))
    }

    @Test
    fun buildsValidHysteria2Yaml() {
        val parsed = CatalogParser.parse(loadBundledCatalog())
        val udpServer = parsed.servers.first { it.protocol == VpnProtocolType.UDP }
        val profile = CatalogPayloadResolver.buildExecutionProfile(udpServer, null)
        val yaml = Hysteria2ConfigBuilder.buildConfigYaml(profile, socksPort = 10808)
        assertTrue(yaml.contains("server: ${udpServer.primaryHost}:"))
        assertTrue(yaml.contains("listen: 127.0.0.1:10808"))
    }
}
