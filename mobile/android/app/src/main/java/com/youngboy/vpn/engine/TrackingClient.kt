package com.youngboy.vpn.engine

import com.youngboy.vpn.model.TunnelState
import com.youngboy.vpn.model.TunnelStats
import com.youngboy.vpn.model.VpnProfileConfig
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicLong
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Suivi de connexion d'un compte : envoie un « heartbeat » signé au serveur, en UDP (principal) avec repli HTTPS.
 * Fonctionne SANS login et SANS que l'API soit joignable (UDP = sans connexion). Ne bloque jamais le tunnel :
 * toutes les erreurs sont avalées, les envois se font dans un thread dédié avec des délais courts.
 *
 * Format du datagramme (texte UTF-8, champs séparés par « | », aucun champ ne contient « | ») :
 *   YB1|user|tsMs|seq|sessionId|status|platform|engine|rxBytes|txBytes|pingMs|host|appVersion|hmacHex
 * hmacHex = HMAC-SHA256(clé = secret du compte, message = tout ce qui précède le dernier « | »).
 *   - Profil SSH      : user = identifiant SSH,  secret = mot de passe SSH
 *   - Profil Hysteria : user = partie avant « : » de l'auth (sinon « hy-<10 hex du SHA-256> »), secret = auth complète
 * Accusé optionnel du serveur : « YB1R|<seq>|OK|<serverTimeMs> ».
 */
class TrackingClient {
    data class Identity(val user: String, val secret: String)

    @Volatile
    var lastAckAtMs: Long = 0L
        private set

    private val seq = AtomicLong(System.currentTimeMillis() / 1000L)

    @Volatile
    private var lastHttpAtMs = 0L

    @Volatile
    private var cachedHost: String? = null

    @Volatile
    private var cachedAddr: InetAddress? = null

    @Volatile
    private var cachedAtMs = 0L
    private var announced = false
    private var httpFailures = 0

    fun identityFor(profile: VpnProfileConfig): Identity? {
        val hy = profile.hysteria
        if (hy == null) {
            if (profile.sshuser.isBlank() || profile.sshpass.isBlank()) return null
            return Identity(profile.sshuser, profile.sshpass)
        }
        val auth = hy.auth
        if (auth.isBlank()) return null
        val user = if (auth.contains(':')) auth.substringBefore(':') else "hy-" + sha256Hex(auth).take(10)
        return Identity(user, auth)
    }

    fun statusOf(state: TunnelState): String = when (state) {
        TunnelState.CONNECTED -> "connected"
        TunnelState.CONNECTING, TunnelState.RECONNECTING -> "reconnecting"
        else -> "disconnected"
    }

    /** Un envoi complet (UDP puis repli HTTP si l'UDP ne reçoit pas d'accusé). Appeler depuis un thread de fond. */
    fun report(
        identity: Identity,
        sessionId: String,
        status: String,
        stats: TunnelStats,
        engine: String,
        targetHost: String,
        udpPort: Int,
        httpBaseUrl: String
    ) {
        val seqNo = seq.incrementAndGet()
        val packet = build(identity, seqNo, sessionId, status, stats, engine)
        var udpSent = false
        if (targetHost.isNotBlank() && udpPort in 1..65535) {
            udpSent = sendUdp(targetHost, udpPort, packet, seqNo)
        }
        val now = System.currentTimeMillis()
        val udpWorking = udpSent && now - lastAckAtMs < 60_000L
        val httpDue = now - lastHttpAtMs >= 30_000L || status == "disconnected"
        if (!udpWorking && httpDue && httpBaseUrl.isNotBlank()) {
            lastHttpAtMs = now
            sendHttp(httpBaseUrl, packet)
        }
    }

    private fun build(id: Identity, seqNo: Long, sessionId: String, status: String, st: TunnelStats, engine: String): String {
        val fields = listOf(
            "YB1",
            clean(id.user),
            System.currentTimeMillis().toString(),
            seqNo.toString(),
            clean(sessionId.take(36)),
            status,
            "android",
            engine,
            st.rxBytes.toString(),
            st.txBytes.toString(),
            (st.pingMs ?: -1L).toString(),
            clean(st.activeSshHost),
            "2.0.0"
        )
        val base = fields.joinToString("|")
        return base + "|" + hmacHex(id.secret, base)
    }

    private fun sendUdp(host: String, port: Int, packet: String, seqNo: Long): Boolean {
        return try {
            val addr = resolve(host) ?: return false
            val data = packet.toByteArray(Charsets.UTF_8)
            DatagramSocket().use { s ->
                s.soTimeout = 1500
                s.send(DatagramPacket(data, data.size, addr, port))
                if (!announced) {
                    announced = true
                    TunnelLog.i("Suivi du compte : heartbeat UDP vers $host:$port")
                }
                try {
                    val buf = ByteArray(256)
                    val rp = DatagramPacket(buf, buf.size)
                    s.receive(rp)
                    val reply = String(rp.data, 0, rp.length, Charsets.UTF_8)
                    if (reply.startsWith("YB1R|$seqNo|")) {
                        if (lastAckAtMs == 0L) TunnelLog.i("Suivi du compte : accusé de réception du serveur (UDP OK)")
                        lastAckAtMs = System.currentTimeMillis()
                    }
                } catch (_: SocketTimeoutException) {
                    // pas d'accusé : serveur sans récepteur UDP, ou UDP bloqué par le réseau
                }
            }
            true
        } catch (_: Throwable) {
            false
        }
    }

    private fun sendHttp(baseUrl: String, packet: String) {
        try {
            val url = URL(baseUrl.trimEnd('/') + "/api/vpn/heartbeat")
            val c = url.openConnection() as HttpURLConnection
            c.requestMethod = "POST"
            c.connectTimeout = 4000
            c.readTimeout = 4000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "text/plain; charset=utf-8")
            c.outputStream.use { it.write(packet.toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            c.disconnect()
            if (code in 200..299) {
                httpFailures = 0
            } else {
                noteHttpFailure("HTTP $code")
            }
        } catch (t: Throwable) {
            noteHttpFailure(t.message ?: t.javaClass.simpleName)
        }
    }

    private fun noteHttpFailure(why: String) {
        httpFailures++
        if (httpFailures == 1 || httpFailures % 20 == 0) {
            TunnelLog.d("Suivi du compte : repli HTTPS indisponible ($why), on réessaiera")
        }
    }

    private fun resolve(host: String): InetAddress? {
        val now = System.currentTimeMillis()
        val cached = cachedAddr
        if (cached != null && cachedHost == host && now - cachedAtMs < 300_000L) return cached
        return try {
            val a = InetAddress.getByName(host)
            cachedAddr = a
            cachedHost = host
            cachedAtMs = now
            a
        } catch (_: Throwable) {
            cached
        }
    }

    private fun clean(s: String): String = s.replace('|', '_').replace('\n', ' ').replace('\r', ' ').take(64)

    private fun hmacHex(secret: String, message: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal(message.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }

    private fun sha256Hex(s: String): String =
        MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
}
