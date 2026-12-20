package com.youngboy.vpn.catalog

import android.content.Context
import org.json.JSONObject

/** Read-only representation of the original Hana JSON. Values are preserved as supplied. */
data class HanaServerEntry(
    val index: Int,
    val name: String,
    val host: String,
    val protocolCode: Int?,
    val tcpPort: String,
    val sslPort: String,
    val openVpnUdpPort: String,
    val dropBearPort: String,
    val proxyPort: String,
    val username: String,
    val password: String,
    val cloudFrontDns: Boolean,
    val rawJson: String
) {
    /** Mapping inferred from the server labels and their protocol-specific fields in this source JSON. */
    val protocolLabel: String
        get() = when (protocolCode) {
            0 -> "OpenVPN"
            1 -> "SSH"
            2 -> "SlowDNS"
            3 -> "UDP"
            4 -> "V2Ray"
            else -> "Protocole non identifié"
        }

    /** Runtime availability is kept separate from the protocol label: a catalogue entry is not a working tunnel. */
    val engineStatus: String
        get() = when (protocolCode) {
            1 -> "Moteur SSH présent · paramètres serveur à valider"
            0 -> "Moteur OpenVPN non intégré dans cette version"
            2 -> "Moteur SlowDNS non intégré dans cette version"
            3 -> "Protocole UDP propriétaire · spécification requise"
            4 -> "Moteur V2Ray non intégré dans cette version"
            else -> "Moteur non identifié"
        }

    val hostCandidates: List<String>
        get() = host.split(';').map { it.trim() }.filter { it.isNotEmpty() }

    val hasCredentials: Boolean get() = username.isNotBlank() || password.isNotBlank()
}

object HanaServerCatalog {
    private const val ASSET_PATH = "configs/hana-servers.json"

    fun load(context: Context): List<HanaServerEntry> {
        val root = context.assets.open(ASSET_PATH).bufferedReader(Charsets.UTF_8).use { it.readText() }
        val servers = JSONObject(root).optJSONArray("Servers")
            ?: throw IllegalArgumentException("Le JSON Hana ne contient pas de tableau Servers.")
        return (0 until servers.length()).map { index ->
            val item = servers.getJSONObject(index)
            HanaServerEntry(
                index = index,
                name = item.optString("Name", "Serveur ${index + 1}"),
                host = item.optString("ServerIPHost", ""),
                protocolCode = if (item.has("Protocol") && !item.isNull("Protocol")) item.optInt("Protocol") else null,
                tcpPort = item.optString("TCPPort", ""),
                sslPort = item.optString("SSLPort", ""),
                openVpnUdpPort = item.optString("OpenVPNUDPPort", ""),
                dropBearPort = item.optString("DropBear", ""),
                proxyPort = item.optString("ProxyPort", ""),
                username = item.optString("Username", ""),
                password = item.optString("Password", ""),
                cloudFrontDns = item.optBoolean("CloudFrontDNS", false),
                rawJson = item.toString()
            )
        }
    }
}
