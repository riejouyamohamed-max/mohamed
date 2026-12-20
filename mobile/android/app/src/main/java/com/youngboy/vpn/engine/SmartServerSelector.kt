package com.youngboy.vpn.engine

import com.youngboy.vpn.model.CatalogServer
import com.youngboy.vpn.model.SmartServerNode
import com.youngboy.vpn.model.VpnProtocolType
import java.net.InetSocketAddress
import java.net.Socket
import kotlin.math.max
import kotlin.math.min

/**
 * Sélection intelligente locale + serveur :
 * Évalue la disponibilité TCP réelle, le jitter, la stabilité et le débit mesuré (Mbps).
 */
object SmartServerSelector {

    fun probeTcpNode(
        existing: SmartServerNode,
        hostOverride: String? = null,
        samples: Int = 2,
        timeoutMs: Int = 3500
    ): SmartServerNode {
        val targetHost = hostOverride?.takeIf { it.isNotBlank() } ?: existing.domain
        val latencies = mutableListOf<Double>()
        repeat(max(1, samples)) {
            val t0 = System.nanoTime()
            val ok = runCatching {
                Socket().use { s ->
                    s.tcpNoDelay = true
                    s.connect(InetSocketAddress(targetHost, existing.port.coerceIn(1, 65535)), timeoutMs)
                }
                true
            }.getOrDefault(false)
            if (ok) {
                val ms = (System.nanoTime() - t0) / 1_000_000.0
                latencies.add(ms)
            }
        }

        if (latencies.isEmpty()) {
            return existing.copy(
                available = false,
                reachable = false,
                latencyMs = null,
                stabilityPct = 0.0,
                speedScore = 0.0,
                qualityLabel = "Hors ligne",
                recommended = false,
                selectionReason = "Injoignable"
            )
        }

        val avgLat = latencies.average()
        val jitter = if (latencies.size >= 2) (latencies.max() - latencies.min()) else 0.0
        val stability = (latencies.size.toDouble() / max(1, samples).toDouble()) * 100.0
        val effectiveMbps = existing.mbps ?: 8.0
        val throughputScore = min(1.0, effectiveMbps / 50.0) * 55.0
        val stabilityScore = (max(0.0, min(100.0, stability)) / 100.0) * 18.0
        val jitterBonus = max(0.0, 1.0 - min(150.0, jitter) / 150.0) * 7.0
        val latencyScore = max(0.0, 1.0 - min(800.0, avgLat) / 800.0) * 20.0
        val totalScore = ((throughputScore + stabilityScore + jitterBonus + latencyScore) * 100.0).toLong() / 100.0

        val quality = when {
            totalScore >= 72.0 -> "Excellent"
            totalScore >= 52.0 -> "Bon"
            totalScore >= 32.0 -> "Moyen"
            else -> "Saturé"
        }

        return existing.copy(
            available = true,
            reachable = true,
            latencyMs = (avgLat * 100.0).toLong() / 100.0,
            jitterMs = (jitter * 100.0).toLong() / 100.0,
            stabilityPct = (stability * 10.0).toLong() / 10.0,
            speedScore = totalScore,
            qualityLabel = quality,
            selectionReason = "Débit ${existing.mbps ?: "n/d"} Mbps · Ping ${avgLat.toInt()} ms · Stabilité ${stability.toInt()}%"
        )
    }

    fun probeCatalogServer(
        server: CatalogServer,
        timeoutMs: Int = 2500
    ): CatalogServer {
        val candidateHosts = server.hosts.ifEmpty { listOf(server.primaryHost) }.filter { it.isNotBlank() }
        if (candidateHosts.isEmpty()) {
            return server.copy(latencyMs = null, reachable = false)
        }
        val probePort = when (server.protocol) {
            VpnProtocolType.OVPN -> server.sslPort.takeIf { it > 0 } ?: server.tcpPort
            VpnProtocolType.V2RAY -> server.sslPort.takeIf { it > 0 } ?: 443
            VpnProtocolType.SSH -> server.dropBearPort.takeIf { it > 0 } ?: server.sslPort
            VpnProtocolType.UDP -> server.sslPort.takeIf { it > 0 } ?: 443
            VpnProtocolType.SLOWDNS -> 53
            VpnProtocolType.WRG -> server.wrg?.endpointPort ?: server.tcpPort.takeIf { it > 0 } ?: 80
            else -> 443
        }.coerceIn(1, 65535)

        var bestLatency: Long? = null
        for (h in candidateHosts.take(2)) {
            val t0 = System.nanoTime()
            val ok = runCatching {
                Socket().use { s ->
                    s.tcpNoDelay = true
                    s.connect(InetSocketAddress(h, probePort), timeoutMs)
                }
                true
            }.getOrDefault(false)
            if (ok) {
                val ms = ((System.nanoTime() - t0) / 1_000_000L).coerceAtLeast(1L)
                if (bestLatency == null || ms < bestLatency) {
                    bestLatency = ms
                }
            }
        }
        return server.copy(
            latencyMs = bestLatency,
            reachable = bestLatency != null
        )
    }

    fun pickBestCatalogServer(
        servers: List<CatalogServer>,
        preferredProtocol: VpnProtocolType? = null,
        preferCloudFront: Boolean = false
    ): CatalogServer? {
        val protoPool = if (preferredProtocol != null) {
            servers.filter { it.protocol == preferredProtocol }.ifEmpty { servers }
        } else {
            servers
        }
        val pool = if (preferCloudFront) {
            protoPool.filter { it.cloudFrontDns }.ifEmpty { protoPool }
        } else {
            protoPool
        }
        return pool
            .sortedWith(
                compareByDescending<CatalogServer> { it.reachable == true }
                    .thenBy { it.latencyMs ?: Long.MAX_VALUE }
            )
            .firstOrNull()
    }

    fun rankNodes(nodes: List<SmartServerNode>): List<SmartServerNode> {
        val sorted = nodes.sortedWith(
            compareByDescending<SmartServerNode> { it.available }
                .thenByDescending { it.speedScore }
        )
        return sorted.mapIndexed { idx, n -> n.copy(recommended = idx == 0 && n.available) }
    }

    fun pickFailoverHost(primaryHost: String, fallbacks: List<String>): String {
        val candidates = (listOf(primaryHost) + fallbacks)
            .flatMap { it.split(';') }
            .map { it.trim() }
            .distinct()
            .filter { it.isNotBlank() }
        for (host in candidates) {
            if (host == primaryHost) continue
            val ok = runCatching {
                Socket().use { s ->
                    s.connect(InetSocketAddress(host, 80), 2500)
                }
                true
            }.getOrDefault(false)
            if (ok) return host
        }
        return primaryHost
    }
}
