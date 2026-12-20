package com.youngboy.vpn

import com.youngboy.vpn.engine.HttpSplitResponseFramer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.nio.charset.StandardCharsets

class HttpSplitFramerTest {

    @Test
    fun consumesIntermediate301And403Before101UpgradeAndPreservesLeftover() {
        val body301 = "<html>Redirect</html>"
        val body403 = "Forbidden"
        val wire = buildString {
            append("HTTP/1.1 301 Moved Permanently\r\n")
            append("Content-Length: ${body301.length}\r\n\r\n")
            append(body301)
            append("HTTP/1.1 403 Forbidden\r\n")
            append("Content-Length: ${body403.length}\r\n\r\n")
            append(body403)
            append("HTTP/1.1 101 PrinceDev\r\n")
            append("Upgrade: websocket\r\n\r\n")
            append("EXTRA_PAYLOAD")
        }

        val res = HttpSplitResponseFramer.consumeUntilTunnelReady(
            ByteArrayInputStream(wire.toByteArray(StandardCharsets.ISO_8859_1))
        )
        assertEquals(
            listOf(
                "HTTP/1.1 301 Moved Permanently",
                "HTTP/1.1 403 Forbidden",
                "HTTP/1.1 101 PrinceDev"
            ),
            res.statuses
        )
        assertEquals("EXTRA_PAYLOAD", String(res.leftover, StandardCharsets.ISO_8859_1))
    }

    @Test
    fun consumesChunked403AndDetectsSshBanner() {
        val chunk = "Access Denied"
        val chunkHex = chunk.length.toString(16)
        val wire = buildString {
            append("HTTP/1.1 403 Forbidden\r\n")
            append("Transfer-Encoding: chunked\r\n\r\n")
            append("$chunkHex\r\n$chunk\r\n0\r\n\r\n")
            append("SSH-2.0-OpenSSH_8.9\r\n")
        }

        val res = HttpSplitResponseFramer.consumeUntilTunnelReady(
            ByteArrayInputStream(wire.toByteArray(StandardCharsets.ISO_8859_1))
        )
        assertEquals(
            listOf("HTTP/1.1 403 Forbidden", "SSH-2.0-OpenSSH_8.9"),
            res.statuses
        )
        assertTrue(String(res.leftover, StandardCharsets.ISO_8859_1).startsWith("SSH-2.0-OpenSSH_8.9"))
    }

    @Test(expected = IllegalStateException::class)
    fun throwsOnTerminal403WithoutUpgradeOrSshBanner() {
        val wire = "HTTP/1.1 403 Forbidden\r\nContent-Length: 9\r\n\r\nForbidden"
        HttpSplitResponseFramer.consumeUntilTunnelReady(
            ByteArrayInputStream(wire.toByteArray(StandardCharsets.ISO_8859_1))
        )
    }
}
