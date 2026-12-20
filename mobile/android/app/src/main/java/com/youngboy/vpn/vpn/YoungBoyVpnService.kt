package com.youngboy.vpn.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.TrafficStats
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.Process
import androidx.core.app.NotificationCompat
import com.youngboy.vpn.BuildConfig
import com.youngboy.vpn.crypto.EncryptedSecretStore
import com.youngboy.vpn.engine.EngineSupportRegistry
import com.youngboy.vpn.engine.HevTunBridge
import com.youngboy.vpn.engine.Hysteria2Engine
import com.youngboy.vpn.engine.OpenVpnBridgeClient
import com.youngboy.vpn.engine.OpenVpnEngine
import com.youngboy.vpn.engine.SlowDnsEngine
import com.youngboy.vpn.engine.SmartServerSelector
import com.youngboy.vpn.engine.SshPayloadClient
import com.youngboy.vpn.engine.UdpCustomEngine
import com.youngboy.vpn.engine.WgGoEngine
import com.youngboy.vpn.engine.WrgWebSocketBridge
import com.youngboy.vpn.engine.XrayEngine
import com.youngboy.vpn.model.LogEntry
import com.youngboy.vpn.model.TunnelState
import com.youngboy.vpn.model.TunnelStats
import com.youngboy.vpn.model.VpnProfileConfig
import com.youngboy.vpn.model.VpnProtocolType
import com.youngboy.vpn.network.ApiClient
import com.youngboy.vpn.network.ApiException
import com.youngboy.vpn.ui.MainActivity
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONObject
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import kotlin.math.roundToInt

object TunnelStateBus {
    private val _stats = MutableStateFlow(TunnelStats())
    val stats: StateFlow<TunnelStats> = _stats

    private val _logs = MutableStateFlow<List<LogEntry>>(emptyList())
    val logs: StateFlow<List<LogEntry>> = _logs

    fun publish(newStats: TunnelStats) {
        _stats.value = newStats
    }

    fun appendLog(level: String, message: String) {
        val entry = LogEntry(System.currentTimeMillis(), level, message)
        val cur = _logs.value
        val next = (cur + entry).takeLast(250)
        _logs.value = next
    }

    fun clearLogs() {
        _logs.value = emptyList()
    }
}

class YoungBoyVpnService : VpnService() {

    private var tunInterface: ParcelFileDescriptor? = null
    private var sshClient: SshPayloadClient? = null
    private var udpEngine: UdpCustomEngine? = null
    private var ovpnBridge: OpenVpnBridgeClient? = null
    private var ovpnEngine: OpenVpnEngine? = null
    private var slowDnsEngine: SlowDnsEngine? = null
    private var xrayEngine: XrayEngine? = null
    private var hysteria2Engine: Hysteria2Engine? = null
    private var wrgBridge: WrgWebSocketBridge? = null
    private var wgGoEngine: WgGoEngine? = null
    @Volatile
    private var hevTunnelStarted: Boolean = false

    private var tunOutStream: FileOutputStream? = null
    private var tunTcpBridge: TunTcpBridge? = null
    private val running = AtomicBoolean(false)
    private var activeProfile: VpnProfileConfig? = null
    private var sessionId: String = UUID.randomUUID().toString()
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    private lateinit var store: EncryptedSecretStore
    private lateinit var apiClient: ApiClient

    override fun onCreate() {
        super.onCreate()
        store = EncryptedSecretStore(applicationContext)
        apiClient = ApiClient(
            baseUrlProvider = { store.getSettings(BuildConfig.DEFAULT_API_URL).apiBaseUrl },
            tokenProvider = { store.getSessionToken() }
        )
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_DISCONNECT -> {
                stopTunnel("Déconnecté par l'utilisateur")
                return START_NOT_STICKY
            }
            ACTION_CONNECT -> {
                val rawJson = intent.getStringExtra(EXTRA_PROFILE_JSON) ?: return START_NOT_STICKY
                val profile = runCatching { VpnProfileConfig.fromJson(JSONObject(rawJson)) }.getOrNull()
                    ?: return START_NOT_STICKY
                val serverLabel = intent.getStringExtra(EXTRA_SERVER_NAME) ?: profile.label
                val autoSelected = intent.getBooleanExtra(EXTRA_AUTO_SELECTED, true)
                startForeground(NOTIF_ID, buildNotification("Connexion vers $serverLabel..."))
                connectTunnelAsync(profile, serverLabel, autoSelected)
                return START_STICKY
            }
        }
        return START_NOT_STICKY
    }

    private fun connectTunnelAsync(profile: VpnProfileConfig, serverLabel: String, autoSelected: Boolean) {
        stopWorkersOnly()
        activeProfile = profile
        sessionId = UUID.randomUUID().toString()
        running.set(true)

        val mode = profile.protocolMode.ifBlank { "ssh_payload" }
        val protoType = VpnProtocolType.fromProtocolMode(mode)

        TunnelStateBus.appendLog("INFO", "Démarrage [$serverLabel] · Protocole=${protoType.badge} ($mode)")
        TunnelStateBus.publish(
            TunnelStats(
                state = TunnelState.CONNECTING,
                activeServerName = serverLabel,
                activeSshHost = profile.sshhost,
                activeProtocolMode = mode,
                autoSelected = autoSelected,
                statusMessage = "Initialisation ${protoType.badge}..."
            )
        )

        registerConnectivityMonitor()

        thread(isDaemon = true, name = "yb-vpn-runner") {
            var currentHost = profile.sshhost
            var failovers = 0
            val settings = store.getSettings(BuildConfig.DEFAULT_API_URL)
            val nativeDir = applicationInfo.nativeLibraryDir

            while (running.get()) {
                try {
                    if (profile.isExpired()) {
                        stopTunnel("Configuration expirée (validité 4 jours terminée).", isError = true)
                        return@thread
                    }

                    val cap = EngineSupportRegistry.checkSupport(protoType, nativeDir)
                    if (!cap.supported) {
                        TunnelStateBus.appendLog("ERR", cap.reason)
                        stopTunnel(cap.reason, isError = true)
                        return@thread
                    }

                    var activeSsh: SshPayloadClient? = null
                    var activeUdp: UdpCustomEngine? = null
                    var activeOvpn: OpenVpnEngine? = null
                    var activeSlowDns: SlowDnsEngine? = null
                    var activeXray: XrayEngine? = null
                    var activeHy2: Hysteria2Engine? = null
                    var activeWgGo: WgGoEngine? = null
                    var activeWrgBridge: WrgWebSocketBridge? = null
                    var assignedLocalIp = "10.88.0.2"
                    var modeText = "Tunnel actif"

                    when (protoType) {
                        VpnProtocolType.OVPN -> {
                            val bridge = OpenVpnBridgeClient(
                                protectSocket = { sock -> protect(sock) },
                                onLog = { msg -> TunnelStateBus.appendLog("OVPN-WS", msg) }
                            )
                            ovpnBridge = bridge
                            bridge.startBridge(profile)

                            val engine = OpenVpnEngine(
                                filesDir = filesDir,
                                nativeLibDir = nativeDir,
                                onLog = { msg -> TunnelStateBus.appendLog("OVPN", msg) },
                                onEstablishTun = { ip, prefix, mtu ->
                                    assignedLocalIp = ip
                                    val pfd = establishTunInterface(
                                        localIp = ip,
                                        prefixLen = prefix,
                                        mtu = mtu
                                    )
                                    tunInterface = pfd
                                    pfd
                                },
                                onConnected = { ip ->
                                    assignedLocalIp = ip
                                    TunnelStateBus.appendLog("OK", "OpenVPN TUN actif ($ip)")
                                }
                            )
                            ovpnEngine = engine
                            activeOvpn = engine
                            engine.start(profile, bridge.localBridgePort)
                            modeText = "Tunnel OpenVPN + CloudFront WS actif ($assignedLocalIp)"
                        }

                        VpnProtocolType.SLOWDNS -> {
                            val dnstt = SlowDnsEngine(
                                nativeLibDir = nativeDir,
                                onLog = { msg -> TunnelStateBus.appendLog("DNS", msg) }
                            )
                            slowDnsEngine = dnstt
                            activeSlowDns = dnstt
                            val localForward = dnstt.start(profile)

                            val sshOverDns = profile.copy(
                                sshhost = "127.0.0.1",
                                port = localForward,
                                proxyHost = "",
                                payload = "",
                                useTls = false
                            )
                            val client = SshPayloadClient(
                                protectSocket = { sock -> protect(sock) },
                                onLog = { msg -> TunnelStateBus.appendLog("SSH", msg) }
                            )
                            client.connect(profile = sshOverDns, overrideHost = "127.0.0.1", localSocksPort = 10808)
                            sshClient = client
                            activeSsh = client

                            startSocks5TunPump(socksPort = 10808, mtu = 1400, localIp = assignedLocalIp)
                            modeText = "Tunnel SlowDNS (dnstt + SSH) actif"
                        }

                        VpnProtocolType.V2RAY -> {
                            val xray = XrayEngine(
                                filesDir = filesDir,
                                nativeLibDir = nativeDir,
                                onLog = { msg -> TunnelStateBus.appendLog("V2RAY", msg) }
                            )
                            xrayEngine = xray
                            activeXray = xray
                            xray.start(profile, socksPort = 10808)

                            startSocks5TunPump(socksPort = 10808, mtu = 1450, localIp = assignedLocalIp)
                            modeText = "Tunnel V2Ray / Xray-core actif (SOCKS5 10808)"
                        }

                        VpnProtocolType.HYSTERIA2 -> {
                            val hy2 = Hysteria2Engine(
                                filesDir = filesDir,
                                nativeLibDir = nativeDir,
                                onLog = { msg -> TunnelStateBus.appendLog("HY2", msg) }
                            )
                            hysteria2Engine = hy2
                            activeHy2 = hy2
                            val mtu = profile.udpConfig.mtu.coerceIn(512, 1500)
                            hy2.start(profile, socksPort = 10808)

                            startSocks5TunPump(socksPort = 10808, mtu = mtu, localIp = assignedLocalIp)
                            modeText = "Tunnel Hysteria2 QUIC actif (${profile.udpConfig.portHopping})"
                        }

                        VpnProtocolType.WRG -> {
                            val wrgCfg = profile.wrgConfig
                                ?: throw IllegalStateException("Configuration Orange WRG manquante dans le profil.")
                            val bridge = WrgWebSocketBridge(
                                protectSocket = { sock -> protect(sock) },
                                onLog = { msg -> TunnelStateBus.appendLog("WRG", msg) }
                            )
                            wrgBridge = bridge
                            activeWrgBridge = bridge
                            val localUdp = bridge.startBridge(wrgCfg)

                            val addrParts = wrgCfg.address.trim().split('/')
                            assignedLocalIp = addrParts.getOrNull(0)?.ifBlank { "10.66.48.6" } ?: "10.66.48.6"
                            val prefixLen = addrParts.getOrNull(1)?.toIntOrNull()?.coerceIn(8, 32) ?: 32
                            val dnsList = wrgCfg.dns.split(',', ';')
                                .map { it.trim() }
                                .filter { it.isNotBlank() && !it.contains(':') }
                            val tunPfd = establishTunInterface(
                                localIp = assignedLocalIp,
                                prefixLen = prefixLen,
                                mtu = 1280,
                                dnsServers = dnsList.ifEmpty { listOf("1.1.1.1", "8.8.8.8") }
                            )

                            val wgEngine = WgGoEngine(
                                context = applicationContext,
                                protectSocketFd = { fd -> protect(fd) },
                                onLog = { msg -> TunnelStateBus.appendLog("WRG-WG", msg) }
                            )
                            wgGoEngine = wgEngine
                            activeWgGo = wgEngine
                            wgEngine.start(wrgCfg, localUdp, tunPfd)
                            modeText = "Tunnel WireGuard WRG actif (${wrgCfg.hostHeader} -> $assignedLocalIp)"
                        }

                        VpnProtocolType.UDP,
                        VpnProtocolType.SSH,
                        VpnProtocolType.SSH_UDP -> {
                            val pureUdp = protoType == VpnProtocolType.UDP
                            val useSsh = protoType == VpnProtocolType.SSH || protoType == VpnProtocolType.SSH_UDP
                            val useUdp = pureUdp || (protoType == VpnProtocolType.SSH_UDP && profile.udpConfig.enabled)

                            if (useSsh) {
                                val client = SshPayloadClient(
                                    protectSocket = { sock -> protect(sock) },
                                    onLog = { msg -> TunnelStateBus.appendLog("SSH", msg) }
                                )
                                client.connect(profile = profile, overrideHost = currentHost, localSocksPort = 10808)
                                sshClient = client
                                activeSsh = client
                            }

                            if (useUdp) {
                                TunnelStateBus.appendLog("UDP", "Démarrage UDP Custom sur $currentHost:${profile.udpConfig.udpPort}")
                                val udp = UdpCustomEngine(protectDatagramSocket = { ds -> protect(ds) })
                                udp.connect(profile = profile, overrideHost = currentHost)
                                udpEngine = udp
                                activeUdp = udp
                            }

                            val mtu = if (useUdp) profile.udpConfig.mtu.coerceIn(512, 1500) else 1450
                            if (useSsh) {
                                startSocks5TunPump(socksPort = 10808, mtu = mtu, localIp = assignedLocalIp)
                            } else {
                                if (tunInterface == null) {
                                    tunInterface = establishTunInterface(localIp = assignedLocalIp, prefixLen = 32, mtu = mtu)
                                    startTunDnsPump()
                                }
                            }
                            modeText = when {
                                useSsh && useUdp -> "Tunnel SSH + UDP Custom (${profile.udpConfig.udpPort})"
                                useUdp -> "Tunnel UDP Custom (${profile.udpConfig.udpPort} · MTU $mtu)"
                                else -> "Tunnel SSH actif (SOCKS5 127.0.0.1:10808)"
                            }
                        }
                    }

                    val myUid = Process.myUid()
                    val baseUidRx = TrafficStats.getUidRxBytes(myUid).let { if (it < 0L) 0L else it }
                    val baseUidTx = TrafficStats.getUidTxBytes(myUid).let { if (it < 0L) 0L else it }
                    val connectedAt = System.currentTimeMillis()
                    var prevRx = 0L
                    var prevTx = 0L
                    var lastStatAt = System.currentTimeMillis()

                    TunnelStateBus.appendLog("OK", modeText)
                    TunnelStateBus.publish(
                        TunnelStats(
                            state = TunnelState.CONNECTED,
                            activeServerName = serverLabel,
                            activeSshHost = currentHost,
                            activeProtocolMode = mode,
                            localIp = assignedLocalIp,
                            pingMs = activeSsh?.lastPingMs ?: activeUdp?.lastPingMs,
                            connectedAtMs = connectedAt,
                            failoverCount = failovers,
                            autoSelected = autoSelected,
                            statusMessage = modeText
                        )
                    )
                    updateNotification("Connecté · $serverLabel ($currentHost)")

                    var loopTick = 0
                    val keepaliveInterval = profile.udpConfig.intervalSec.coerceIn(3, 60)
                    while (
                        running.get() &&
                        (activeSsh == null || activeSsh.isConnected()) &&
                        (activeUdp == null || activeUdp.isConnected()) &&
                        (activeOvpn == null || activeOvpn.isRunning()) &&
                        (activeSlowDns == null || activeSlowDns.isRunning()) &&
                        (activeXray == null || activeXray.isRunning()) &&
                        (activeHy2 == null || activeHy2.isRunning()) &&
                        (activeWgGo == null || activeWgGo.isRunning()) &&
                        (activeWrgBridge == null || activeWrgBridge.isConnected())
                    ) {
                        Thread.sleep(1000)
                        loopTick++
                        val now = System.currentTimeMillis()
                        val elapsedSec = ((now - lastStatAt).coerceAtLeast(500L)) / 1000.0

                        val (rx, tx) = readTrafficCounters(
                            myUid = myUid,
                            baseUidRx = baseUidRx,
                            baseUidTx = baseUidTx,
                            activeSsh = activeSsh,
                            activeUdp = activeUdp,
                            activeWgGo = activeWgGo
                        )

                        val deltaRx = (rx - prevRx).coerceAtLeast(0L)
                        val deltaTx = (tx - prevTx).coerceAtLeast(0L)
                        val dlMbps = (deltaRx * 8.0) / elapsedSec / 1_000_000.0
                        val ulMbps = (deltaTx * 8.0) / elapsedSec / 1_000_000.0
                        val dlKb = (deltaRx / elapsedSec) / 1024.0
                        val ulKb = (deltaTx / elapsedSec) / 1024.0
                        prevRx = rx
                        prevTx = tx
                        lastStatAt = now

                        var ping = activeSsh?.lastPingMs ?: activeUdp?.lastPingMs
                        if (loopTick % keepaliveInterval == 0) {
                            val sshPing = activeSsh?.sendKeepAliveProbe()
                            val udpPing = activeUdp?.sendKeepAliveProbe()
                            ping = sshPing ?: udpPing ?: ping
                        }

                        val snapshot = TunnelStats(
                            state = TunnelState.CONNECTED,
                            activeServerName = serverLabel,
                            activeSshHost = currentHost,
                            activeProtocolMode = mode,
                            localIp = assignedLocalIp,
                            pingMs = ping,
                            downloadMbps = (dlMbps * 100.0).roundToInt() / 100.0,
                            uploadMbps = (ulMbps * 100.0).roundToInt() / 100.0,
                            downloadKbPerSec = (dlKb * 100.0).roundToInt() / 100.0,
                            uploadKbPerSec = (ulKb * 100.0).roundToInt() / 100.0,
                            rxBytes = rx,
                            txBytes = tx,
                            connectedAtMs = connectedAt,
                            failoverCount = failovers,
                            autoSelected = autoSelected,
                            statusMessage = modeText
                        )
                        TunnelStateBus.publish(snapshot)

                        if (loopTick % 5 == 1) {
                            try {
                                apiClient.sendTelemetryHeartbeat(sessionId, profile, snapshot)
                            } catch (apiErr: ApiException) {
                                if (apiErr.code == 403) {
                                    stopTunnel("Compte bloqué ou désactivé par l'administrateur.", isError = true)
                                    return@thread
                                }
                            } catch (_: Throwable) {
                                // Ignore offline telemetry failure cleanly
                            }
                        }
                    }

                    if (!running.get()) break
                    if (!settings.autoReconnect) {
                        stopTunnel("Connexion VPN interrompue")
                        break
                    }
                    stopWorkersOnly()
                    running.set(true)
                    failovers++
                    val nextHost = SmartServerSelector.pickFailoverHost(currentHost, profile.fallbackHosts)
                    currentHost = nextHost
                    TunnelStateBus.appendLog("WARN", "Reconnexion auto #$failovers vers $currentHost")
                    TunnelStateBus.publish(
                        TunnelStateBus.stats.value.copy(
                            state = TunnelState.RECONNECTING,
                            activeSshHost = currentHost,
                            failoverCount = failovers,
                            statusMessage = "Basculement intelligent vers $currentHost..."
                        )
                    )
                    updateNotification("Reconnexion vers $currentHost...")
                    Thread.sleep(2000)
                } catch (err: Throwable) {
                    if (!running.get()) break
                    val msg = err.message ?: "Erreur tunnel VPN"
                    TunnelStateBus.appendLog("ERR", msg)
                    if (!store.getSettings(BuildConfig.DEFAULT_API_URL).autoReconnect) {
                        stopTunnel("Échec tunnel : $msg", isError = true)
                        break
                    }
                    stopWorkersOnly()
                    running.set(true)
                    failovers++
                    currentHost = SmartServerSelector.pickFailoverHost(currentHost, profile.fallbackHosts)
                    TunnelStateBus.publish(
                        TunnelStats(
                            state = TunnelState.RECONNECTING,
                            activeServerName = serverLabel,
                            activeSshHost = currentHost,
                            activeProtocolMode = mode,
                            failoverCount = failovers,
                            autoSelected = autoSelected,
                            statusMessage = "Nouvel essai ($currentHost) : $msg"
                        )
                    )
                    runCatching { Thread.sleep(3000) }
                }
            }
        }
    }

    private fun readTrafficCounters(
        myUid: Int,
        baseUidRx: Long,
        baseUidTx: Long,
        activeSsh: SshPayloadClient?,
        activeUdp: UdpCustomEngine?,
        activeWgGo: WgGoEngine? = null
    ): Pair<Long, Long> {
        if (activeWgGo != null && activeWgGo.isRunning()) {
            val (wgRx, wgTx) = activeWgGo.readTrafficBytes()
            if (wgRx + wgTx > 0L) return wgRx to wgTx
        }
        if (hevTunnelStarted && HevTunBridge.isAvailable()) {
            val st = runCatching { HevTunBridge.TProxyGetStats() }.getOrNull()
            if (st != null && st.size >= 4) {
                return st[3].coerceAtLeast(0L) to st[1].coerceAtLeast(0L)
            }
        }
        val sshRx = activeSsh?.rxBytes?.get() ?: 0L
        val sshTx = activeSsh?.txBytes?.get() ?: 0L
        val udpRx = activeUdp?.rxBytes?.get() ?: 0L
        val udpTx = activeUdp?.txBytes?.get() ?: 0L
        if (sshRx + sshTx + udpRx + udpTx > 0L) {
            return (sshRx + udpRx) to (sshTx + udpTx)
        }
        val curRx = TrafficStats.getUidRxBytes(myUid).let { if (it < 0L) 0L else it }
        val curTx = TrafficStats.getUidTxBytes(myUid).let { if (it < 0L) 0L else it }
        return (curRx - baseUidRx).coerceAtLeast(0L) to (curTx - baseUidTx).coerceAtLeast(0L)
    }

    private fun startSocks5TunPump(socksPort: Int, mtu: Int, localIp: String) {
        if (tunInterface == null) {
            tunInterface = establishTunInterface(localIp = localIp, prefixLen = 32, mtu = mtu)
        }
        val tunFd = tunInterface ?: return
        if (HevTunBridge.isAvailable()) {
            val cfgFile = HevTunBridge.writeSocks5Config(
                configFile = File(filesDir, "hev_tun.yml"),
                mtu = mtu,
                socksPort = socksPort,
                ipv4Address = localIp
            )
            HevTunBridge.TProxyStartService(cfgFile.absolutePath, tunFd.fd)
            hevTunnelStarted = true
            TunnelStateBus.appendLog("TUN", "hev-socks5-tunnel actif (TCP+UDP -> 127.0.0.1:$socksPort)")
        } else {
            startTunDnsPump()
            TunnelStateBus.appendLog("TUN", "Pont Kotlin TUN actif (127.0.0.1:$socksPort, libhev-socks5-tunnel absent)")
        }
    }

    private fun establishTunInterface(
        localIp: String = "10.88.0.2",
        prefixLen: Int = 32,
        mtu: Int = 1450,
        dnsServers: List<String> = listOf("1.1.1.1", "8.8.8.8")
    ): ParcelFileDescriptor {
        val builder = Builder()
            .setSession("YoungBoy VPN")
            .setMtu(mtu.coerceIn(512, 1500))
            .addAddress(localIp, prefixLen.coerceIn(8, 32))
            .addRoute("0.0.0.0", 0)
        dnsServers.ifEmpty { listOf("1.1.1.1", "8.8.8.8") }.forEach { dns ->
            runCatching { builder.addDnsServer(dns) }
        }
        runCatching { builder.addDisallowedApplication(packageName) }
        return builder.establish() ?: throw IllegalStateException("Impossible d'ouvrir l'interface TUN Android.")
    }

    private fun startTunDnsPump() {
        val fd = tunInterface ?: return
        thread(isDaemon = true, name = "yb-tun-dns-pump") {
            val input = FileInputStream(fd.fileDescriptor)
            val output = FileOutputStream(fd.fileDescriptor)
            tunOutStream = output
            if (tunTcpBridge == null) {
                tunTcpBridge = TunTcpBridge(
                    sshClientProvider = { sshClient },
                    tunOutProvider = { tunOutStream },
                    isRunning = { running.get() && tunInterface != null }
                )
            }
            val packet = ByteArray(4096)
            while (running.get() && tunInterface != null) {
                val len = runCatching { input.read(packet) }.getOrElse { -1 }
                if (len < 0) break
                if (len < 28) continue
                val version = (packet[0].toInt() ushr 4) and 0x0F
                if (version != 4) continue
                val ihl = (packet[0].toInt() and 0x0F) * 4
                val proto = packet[9].toInt() and 0xFF
                if (proto == 17 && len >= ihl + 8) {
                    val dstPort = ((packet[ihl + 2].toInt() and 0xFF) shl 8) or (packet[ihl + 3].toInt() and 0xFF)
                    if (dstPort == 53) {
                        val copy = packet.copyOf(len)
                        thread(isDaemon = true) {
                            forwardDnsPacket(copy, ihl, output)
                        }
                    }
                } else if (proto == 6 && len >= ihl + 20) {
                    tunTcpBridge?.handleIpPacket(packet, len, ihl)
                }
            }
        }
    }

    private fun forwardDnsPacket(reqPacket: ByteArray, ihl: Int, tunOut: FileOutputStream) {
        val udpOffset = ihl
        val dnsPayload = reqPacket.copyOfRange(udpOffset + 8, reqPacket.size)
        if (dnsPayload.size < 12) return

        val client = sshClient
        val udp = udpEngine
        val mode = activeProfile?.protocolMode ?: "ssh_payload"
        val preferUdp = (mode != "ssh_payload") && activeProfile?.udpConfig?.dnsUdpForward == true && udp?.isConnected() == true

        var dnsResp: ByteArray? = null
        if (preferUdp) {
            dnsResp = udp?.forwardDnsDatagram(dnsPayload)
        }
        if (dnsResp == null && client != null && client.isConnected()) {
            dnsResp = runCatching {
                val ch = client.openDirectTcp("1.1.1.1", 53)
                try {
                    val out = DataOutputStream(ch.outputStream)
                    out.writeShort(dnsPayload.size)
                    out.write(dnsPayload)
                    out.flush()
                    val inp = DataInputStream(ch.inputStream)
                    val respLen = inp.readUnsignedShort()
                    val buf = ByteArray(respLen)
                    inp.readFully(buf)
                    client.txBytes.addAndGet(dnsPayload.size.toLong())
                    client.rxBytes.addAndGet(respLen.toLong())
                    buf
                } finally {
                    runCatching { ch.disconnect() }
                }
            }.getOrNull()
        }
        if (dnsResp == null && udp != null && udp.isConnected()) {
            dnsResp = udp.forwardDnsDatagram(dnsPayload)
        }
        val finalResp = dnsResp ?: return

        val respPacket = buildIpv4UdpPacket(
            srcIp = reqPacket.copyOfRange(16, 20),
            dstIp = reqPacket.copyOfRange(12, 16),
            srcPort = 53,
            dstPort = ((reqPacket[udpOffset].toInt() and 0xFF) shl 8) or (reqPacket[udpOffset + 1].toInt() and 0xFF),
            payload = finalResp
        )
        synchronized(tunOut) {
            runCatching { tunOut.write(respPacket) }
        }
    }

    private fun buildIpv4UdpPacket(
        srcIp: ByteArray,
        dstIp: ByteArray,
        srcPort: Int,
        dstPort: Int,
        payload: ByteArray
    ): ByteArray {
        val totalLen = 20 + 8 + payload.size
        val buf = ByteBuffer.allocate(totalLen)
        buf.put(0x45.toByte())
        buf.put(0x00.toByte())
        buf.putShort(totalLen.toShort())
        buf.putShort(0)
        buf.putShort(0x4000.toShort())
        buf.put(64.toByte())
        buf.put(17.toByte())
        buf.putShort(0)
        buf.put(srcIp)
        buf.put(dstIp)

        val raw = buf.array()
        var sum = 0
        for (i in 0 until 20 step 2) {
            sum += ((raw[i].toInt() and 0xFF) shl 8) or (raw[i + 1].toInt() and 0xFF)
        }
        while ((sum ushr 16) != 0) {
            sum = (sum and 0xFFFF) + (sum ushr 16)
        }
        buf.putShort(10, (sum.inv() and 0xFFFF).toShort())

        buf.position(20)
        buf.putShort(srcPort.toShort())
        buf.putShort(dstPort.toShort())
        buf.putShort((8 + payload.size).toShort())
        buf.putShort(0)
        buf.put(payload)
        return buf.array()
    }

    private fun registerConnectivityMonitor() {
        unregisterConnectivityMonitor()
        val cm = getSystemService(CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val req = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onLost(network: Network) {
                if (running.get()) {
                    TunnelStateBus.appendLog("WARN", "Changement réseau détecté")
                    TunnelStateBus.publish(
                        TunnelStateBus.stats.value.copy(
                            state = TunnelState.RECONNECTING,
                            statusMessage = "Changement réseau détecté, maintien du tunnel..."
                        )
                    )
                }
            }
        }
        networkCallback = cb
        runCatching { cm.registerNetworkCallback(req, cb) }
    }

    private fun unregisterConnectivityMonitor() {
        val cm = getSystemService(CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        networkCallback?.let { runCatching { cm.unregisterNetworkCallback(it) } }
        networkCallback = null
    }

    private fun stopWorkersOnly() {
        running.set(false)
        if (hevTunnelStarted && HevTunBridge.isAvailable()) {
            runCatching { HevTunBridge.TProxyStopService() }
        }
        hevTunnelStarted = false
        runCatching { tunTcpBridge?.closeAll() }
        tunTcpBridge = null
        tunOutStream = null
        runCatching { ovpnEngine?.stop() }
        ovpnEngine = null
        runCatching { ovpnBridge?.stop() }
        ovpnBridge = null
        runCatching { slowDnsEngine?.stop() }
        slowDnsEngine = null
        runCatching { xrayEngine?.stop() }
        xrayEngine = null
        runCatching { hysteria2Engine?.stop() }
        hysteria2Engine = null
        runCatching { wgGoEngine?.stop() }
        wgGoEngine = null
        runCatching { wrgBridge?.stop() }
        wrgBridge = null
        runCatching { sshClient?.disconnect() }
        sshClient = null
        runCatching { udpEngine?.disconnect() }
        udpEngine = null
        runCatching { tunInterface?.close() }
        tunInterface = null
    }

    private fun stopTunnel(reason: String, isError: Boolean = false) {
        val last = TunnelStateBus.stats.value
        val prof = activeProfile
        stopWorkersOnly()
        unregisterConnectivityMonitor()
        TunnelStateBus.appendLog(if (isError) "ERR" else "INFO", reason)
        if (prof != null) {
            thread(isDaemon = true) {
                runCatching {
                    apiClient.sendTelemetryHeartbeat(
                        sessionId,
                        prof,
                        last.copy(state = TunnelState.DISCONNECTED, statusMessage = reason)
                    )
                }
            }
        }
        TunnelStateBus.publish(
            TunnelStats(
                state = if (isError) TunnelState.ERROR else TunnelState.DISCONNECTED,
                localIp = "172.16.0.1",
                statusMessage = reason
            )
        )
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        stopWorkersOnly()
        unregisterConnectivityMonitor()
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            val ch = NotificationChannel(CHANNEL_ID, "YoungBoy VPN Tunnel", NotificationManager.IMPORTANCE_LOW)
            nm.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, YoungBoyVpnService::class.java).setAction(ACTION_DISCONNECT),
            PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("YoungBoy VPN")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setContentIntent(openIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Déconnecter", stopIntent)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification(text: String) {
        if (!store.getSettings(BuildConfig.DEFAULT_API_URL).notificationsEnabled) return
        val nm = getSystemService(NotificationManager::class.java)
        nm.notify(NOTIF_ID, buildNotification(text))
    }

    companion object {
        const val ACTION_CONNECT = "com.youngboy.vpn.ACTION_CONNECT"
        const val ACTION_DISCONNECT = "com.youngboy.vpn.ACTION_DISCONNECT"
        const val EXTRA_PROFILE_JSON = "extra_profile_json"
        const val EXTRA_SERVER_NAME = "extra_server_name"
        const val EXTRA_AUTO_SELECTED = "extra_auto_selected"
        private const val CHANNEL_ID = "youngboy_vpn_channel"
        private const val NOTIF_ID = 2001
    }
}
