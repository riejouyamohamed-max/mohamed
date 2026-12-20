package com.youngboy.vpn

import com.youngboy.vpn.engine.EngineSupportRegistry
import com.youngboy.vpn.model.CatalogPayloadResolver
import com.youngboy.vpn.model.VpnProtocolType
import com.youngboy.vpn.parser.CatalogParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class CatalogAndPayloadTest {

    private fun loadBundledCatalog(): String {
        val candidates = listOf(
            File("src/main/assets/server-vpn-hana-pro-vpn-decoded.json"),
            File("app/src/main/assets/server-vpn-hana-pro-vpn-decoded.json"),
            File("../../config/server-vpn-hana-pro-vpn-decoded.json")
        )
        val file = candidates.firstOrNull { it.exists() }
            ?: error("Impossible de trouver server-vpn-hana-pro-vpn-decoded.json depuis ${File(".").absolutePath}")
        return file.readText(Charsets.UTF_8)
    }

    @Test
    fun parsesAll34ServersAnd428TweaksWithDistinctProtocols() {
        val parsed = CatalogParser.parse(loadBundledCatalog())
        assertEquals(34, parsed.servers.size)
        assertEquals(428, parsed.tweaks.size)

        val byProto = parsed.servers.groupingBy { it.protocol }.eachCount()
        assertTrue((byProto[VpnProtocolType.OVPN] ?: 0) > 0)
        assertTrue((byProto[VpnProtocolType.SSH] ?: 0) > 0)
        assertTrue((byProto[VpnProtocolType.SLOWDNS] ?: 0) > 0)
        assertTrue((byProto[VpnProtocolType.UDP] ?: 0) > 0)
        assertTrue((byProto[VpnProtocolType.V2RAY] ?: 0) > 0)

        val cameroonTweaks = parsed.tweaks.filter { it.isCameroon }
        assertTrue("Des tweaks Cameroun (Orange/MTN/Camtel) doivent être détectés", cameroonTweaks.isNotEmpty())
        assertTrue(cameroonTweaks.any { it.name.contains("Orange", ignoreCase = true) })
    }

    @Test
    fun splitsSemicolonHostsAndResolvesDefaultProxy() {
        val parsed = CatalogParser.parse(loadBundledCatalog())
        val multiHostServer = parsed.servers.firstOrNull { it.hosts.size > 1 }
        assertNotNull("Un serveur multi-hôtes (séparés par ';') doit exister dans le catalogue", multiHostServer)
        val srv = multiHostServer!!
        assertEquals(srv.hosts.first(), CatalogPayloadResolver.resolveProxyHost("[Default]", srv))
        assertEquals("www.peddygist.com", CatalogPayloadResolver.resolveProxyHost("www.peddygist.com", srv))
    }

    @Test
    fun rendersSplitPayloadAndPatchesOvpnForCameroonOrange() {
        val parsed = CatalogParser.parse(loadBundledCatalog())
        val ovpnServer = parsed.servers.first { it.protocol == VpnProtocolType.OVPN && it.openVpnCertificate.isNotBlank() }
        val orangeTweak = parsed.tweaks.first {
            it.isCameroon && it.name.contains("Orange", ignoreCase = true) && it.payload.isNotBlank()
        }

        val profile = CatalogPayloadResolver.buildExecutionProfile(ovpnServer, orangeTweak, boostEnabled = true)
        assertEquals("ovpn", profile.protocolMode)
        assertEquals(ovpnServer.primaryHost, profile.distribution)

        val rendered = CatalogPayloadResolver.renderPayload(
            rawPayload = profile.payload,
            hostHeader = profile.distribution,
            port = profile.port
        )
        assertTrue(rendered.contains(profile.distribution))
        assertFalse(rendered.contains("[host]", ignoreCase = true))
        assertFalse(rendered.contains("[crlf]", ignoreCase = true))
        assertTrue(rendered.endsWith("\r\n\r\n"))

        val patchedOvpn = CatalogPayloadResolver.patchOvpnProfile(
            rawCertificate = ovpnServer.openVpnCertificate,
            localBridgeHost = "127.0.0.1",
            localBridgePort = 39871
        )
        assertTrue(patchedOvpn.contains("remote 127.0.0.1 39871"))
    }

    @Test
    fun engineSupportRegistryReportsHonestNativeCapabilities() {
        assertTrue(EngineSupportRegistry.checkSupport(VpnProtocolType.SSH, null).supported)
        assertTrue(EngineSupportRegistry.checkSupport(VpnProtocolType.UDP, null).supported)

        val ovpn = EngineSupportRegistry.checkSupport(VpnProtocolType.OVPN, null)
        assertFalse(ovpn.supported)
        assertEquals("libovpnexec.so", ovpn.requiredNativeLibrary)

        val slowDns = EngineSupportRegistry.checkSupport(VpnProtocolType.SLOWDNS, null)
        assertFalse(slowDns.supported)
        assertEquals("libdnstt.so", slowDns.requiredNativeLibrary)

        val v2ray = EngineSupportRegistry.checkSupport(VpnProtocolType.V2RAY, null)
        assertFalse(v2ray.supported)
        assertEquals("libxray.so", v2ray.requiredNativeLibrary)

        val hy2 = EngineSupportRegistry.checkSupport(VpnProtocolType.HYSTERIA2, null)
        assertFalse(hy2.supported)
        assertEquals("libhysteria2.so", hy2.requiredNativeLibrary)
    }
}
