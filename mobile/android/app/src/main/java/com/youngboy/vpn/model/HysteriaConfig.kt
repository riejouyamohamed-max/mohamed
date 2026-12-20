package com.youngboy.vpn.model

import org.json.JSONObject

/**
 * Configuration d'un serveur UDP Hysteria (v2 par défaut, v1 supportée).
 *
 * [portSpec] suit la syntaxe Hysteria : « 443 », « 20000-50000 » (saut de ports : début-fin)
 * ou un mélange « 443,20000-30000 ».
 */
data class HysteriaConfig(
    val version: Int = 2,
    val server: String,
    val portSpec: String = "443",
    val auth: String = "",
    /** v2 : « salamander » ou vide. v1 : « xplus » ou vide (le secret est [obfsPassword]). */
    val obfsType: String = "",
    val obfsPassword: String = "",
    val sni: String = "",
    val insecure: Boolean = false,
    val pinSha256: String = "",
    val upMbps: Int = 0,
    val downMbps: Int = 0,
    val hopIntervalSec: Int = 30,
    val alpn: String = ""
) {
    val isPortHopping: Boolean get() = portSpec.contains('-') || portSpec.contains(',')

    /** Premier port du premier intervalle (affichage / profil). */
    val firstPort: Int get() = portSpec.substringBefore(',').substringBefore('-').trim().toIntOrNull() ?: 443

    /** Adresse « hôte:ports » telle qu'attendue par le client Hysteria. */
    fun serverAddress(): String {
        val h = if (server.contains(':') && !server.startsWith("[")) "[$server]" else server
        return "$h:$portSpec"
    }

    fun toJson(): JSONObject = JSONObject().apply {
        put("version", version)
        put("server", server)
        put("portSpec", portSpec)
        put("auth", auth)
        put("obfsType", obfsType)
        put("obfsPassword", obfsPassword)
        put("sni", sni)
        put("insecure", insecure)
        put("pinSha256", pinSha256)
        put("upMbps", upMbps)
        put("downMbps", downMbps)
        put("hopIntervalSec", hopIntervalSec)
        put("alpn", alpn)
    }

    companion object {
        fun fromJson(o: JSONObject): HysteriaConfig = HysteriaConfig(
            version = o.optInt("version", 2),
            server = o.optString("server", ""),
            portSpec = o.optString("portSpec", "443").ifBlank { "443" },
            auth = o.optString("auth", ""),
            obfsType = o.optString("obfsType", ""),
            obfsPassword = o.optString("obfsPassword", ""),
            sni = o.optString("sni", ""),
            insecure = o.optBoolean("insecure", false),
            pinSha256 = o.optString("pinSha256", ""),
            upMbps = o.optInt("upMbps", 0),
            downMbps = o.optInt("downMbps", 0),
            hopIntervalSec = o.optInt("hopIntervalSec", 30),
            alpn = o.optString("alpn", "")
        )

        /**
         * Construit la spécification de ports depuis les champs « port de début » / « port de fin ».
         * Fin vide ou égale au début → port unique. Lève IllegalArgumentException si invalide.
         */
        fun portSpecFrom(start: String, end: String): String {
            val s = start.trim().toIntOrNull()
                ?: throw IllegalArgumentException("Port de début invalide.")
            require(s in 1..65535) { "Le port de début doit être entre 1 et 65535." }
            val eText = end.trim()
            if (eText.isEmpty()) return s.toString()
            val e = eText.toIntOrNull() ?: throw IllegalArgumentException("Port de fin invalide.")
            require(e in 1..65535) { "Le port de fin doit être entre 1 et 65535." }
            require(e >= s) { "Le port de fin doit être supérieur ou égal au port de début." }
            return if (e == s) s.toString() else "$s-$e"
        }

        /** Valide une spécification libre (« 443,20000-30000 »). Retourne la forme nettoyée. */
        fun normalizePortSpec(spec: String): String {
            val parts = spec.split(',').map { it.trim() }.filter { it.isNotEmpty() }
            require(parts.isNotEmpty()) { "Port manquant." }
            return parts.joinToString(",") { part ->
                val a = part.substringBefore('-').trim()
                val b = if (part.contains('-')) part.substringAfter('-').trim() else ""
                portSpecFrom(a, b)
            }
        }
    }
}
