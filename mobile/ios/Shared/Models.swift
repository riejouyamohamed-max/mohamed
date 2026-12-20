import Foundation

public struct SpeedBoostConfig: Codable, Equatable {
    public var enabled: Bool
    public var tcpNoDelay: Bool
    public var recvBufferBytes: Int
    public var sendBufferBytes: Int
    public var sshWindowSize: Int
    public var sshPacketSize: Int
    public var keepAliveIntervalSec: Int
    public var keepAliveMaxMissed: Int
    public var multiStreamProbes: Int
    public var autoSwitchThresholdPct: Int

    public init(
        enabled: Bool = true,
        tcpNoDelay: Bool = true,
        recvBufferBytes: Int = 262_144,
        sendBufferBytes: Int = 262_144,
        sshWindowSize: Int = 2_097_152,
        sshPacketSize: Int = 32_768,
        keepAliveIntervalSec: Int = 20,
        keepAliveMaxMissed: Int = 3,
        multiStreamProbes: Int = 2,
        autoSwitchThresholdPct: Int = 35
    ) {
        self.enabled = enabled
        self.tcpNoDelay = tcpNoDelay
        self.recvBufferBytes = recvBufferBytes
        self.sendBufferBytes = sendBufferBytes
        self.sshWindowSize = sshWindowSize
        self.sshPacketSize = sshPacketSize
        self.keepAliveIntervalSec = keepAliveIntervalSec
        self.keepAliveMaxMissed = keepAliveMaxMissed
        self.multiStreamProbes = multiStreamProbes
        self.autoSwitchThresholdPct = autoSwitchThresholdPct
    }
}

public struct UdpTunnelConfig: Codable, Equatable {
    public var enabled: Bool
    public var protocolMode: String
    public var udpPort: Int
    public var portHopping: String
    public var obfsType: String
    public var obfsPassword: String
    public var intervalSec: Int
    public var bufferKb: Int
    public var mtu: Int
    public var upMbps: Int
    public var downMbps: Int
    public var badVpnPort: Int
    public var dnsUdpForward: Bool

    public init(
        enabled: Bool = false,
        protocolMode: String = "ssh_payload",
        udpPort: Int = 41234,
        portHopping: String = "41234-41300",
        obfsType: String = "none",
        obfsPassword: String = "",
        intervalSec: Int = 5,
        bufferKb: Int = 512,
        mtu: Int = 1360,
        upMbps: Int = 50,
        downMbps: Int = 150,
        badVpnPort: Int = 7300,
        dnsUdpForward: Bool = true
    ) {
        self.enabled = enabled
        self.protocolMode = protocolMode
        self.udpPort = udpPort
        self.portHopping = portHopping
        self.obfsType = obfsType
        self.obfsPassword = obfsPassword
        self.intervalSec = intervalSec
        self.bufferKb = bufferKb
        self.mtu = mtu
        self.upMbps = upMbps
        self.downMbps = downMbps
        self.badVpnPort = badVpnPort
        self.dnsUdpForward = dnsUdpForward
    }

    enum CodingKeys: String, CodingKey {
        case enabled, protocolMode, udpPort, portHopping, obfsType, obfsPassword
        case intervalSec, bufferKb, mtu, upMbps, downMbps, badVpnPort, dnsUdpForward
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let mode = try c.decodeIfPresent(String.self, forKey: .protocolMode) ?? "ssh_payload"
        protocolMode = mode
        let rawEnabled = try c.decodeIfPresent(Bool.self, forKey: .enabled) ?? (mode != "ssh_payload")
        enabled = mode == "ssh_payload" ? false : rawEnabled
        udpPort = try c.decodeIfPresent(Int.self, forKey: .udpPort) ?? 41234
        portHopping = try c.decodeIfPresent(String.self, forKey: .portHopping) ?? "41234-41300"
        obfsType = try c.decodeIfPresent(String.self, forKey: .obfsType) ?? "none"
        obfsPassword = try c.decodeIfPresent(String.self, forKey: .obfsPassword) ?? ""
        intervalSec = try c.decodeIfPresent(Int.self, forKey: .intervalSec) ?? 5
        bufferKb = try c.decodeIfPresent(Int.self, forKey: .bufferKb) ?? 512
        mtu = try c.decodeIfPresent(Int.self, forKey: .mtu) ?? 1360
        upMbps = try c.decodeIfPresent(Int.self, forKey: .upMbps) ?? 50
        downMbps = try c.decodeIfPresent(Int.self, forKey: .downMbps) ?? 150
        badVpnPort = try c.decodeIfPresent(Int.self, forKey: .badVpnPort) ?? 7300
        dnsUdpForward = try c.decodeIfPresent(Bool.self, forKey: .dnsUdpForward) ?? true
    }

    public static func fromDictionary(_ dict: [String: Any]?, defaultMode: String = "ssh_payload") -> UdpTunnelConfig {
        guard let d = dict else {
            return UdpTunnelConfig(enabled: defaultMode != "ssh_payload", protocolMode: defaultMode)
        }
        let mode = (d["protocolMode"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? defaultMode
        let rawEnabled = (d["enabled"] as? Bool) ?? (mode != "ssh_payload")
        let enabled = mode == "ssh_payload" ? false : rawEnabled
        return UdpTunnelConfig(
            enabled: enabled,
            protocolMode: mode,
            udpPort: (d["udpPort"] as? NSNumber)?.intValue ?? 41234,
            portHopping: (d["portHopping"] as? String) ?? "41234-41300",
            obfsType: (d["obfsType"] as? String) ?? "none",
            obfsPassword: (d["obfsPassword"] as? String) ?? "",
            intervalSec: (d["intervalSec"] as? NSNumber)?.intValue ?? 5,
            bufferKb: (d["bufferKb"] as? NSNumber)?.intValue ?? 512,
            mtu: (d["mtu"] as? NSNumber)?.intValue ?? 1360,
            upMbps: (d["upMbps"] as? NSNumber)?.intValue ?? 50,
            downMbps: (d["downMbps"] as? NSNumber)?.intValue ?? 150,
            badVpnPort: (d["badVpnPort"] as? NSNumber)?.intValue ?? 7300,
            dnsUdpForward: (d["dnsUdpForward"] as? Bool) ?? true
        )
    }

    public func toDictionary() -> [String: Any] {
        [
            "enabled": enabled,
            "protocolMode": protocolMode,
            "udpPort": udpPort,
            "portHopping": portHopping,
            "obfsType": obfsType,
            "obfsPassword": obfsPassword,
            "intervalSec": intervalSec,
            "bufferKb": bufferKb,
            "mtu": mtu,
            "upMbps": upMbps,
            "downMbps": downMbps,
            "badVpnPort": badVpnPort,
            "dnsUdpForward": dnsUdpForward
        ]
    }
}

public struct WrgTunnelConfig: Codable, Equatable {
    public var relayId: Int
    public var label: String
    public var displayName: String
    public var country: String
    public var flag: String
    public var privateKey: String
    public var address: String
    public var serverPublicKey: String
    public var endpointHost: String
    public var endpointPort: Int
    public var wsPath: String
    public var hostHeader: String
    public var dns: String

    public init(
        relayId: Int = 1,
        label: String = "orange-wrg",
        displayName: String = "Orange WRG",
        country: String = "CM",
        flag: String = "🇨🇲",
        privateKey: String = "",
        address: String = "",
        serverPublicKey: String = "",
        endpointHost: String = "",
        endpointPort: Int = 80,
        wsPath: String = "/wg",
        hostHeader: String = "",
        dns: String = "1.1.1.1"
    ) {
        self.relayId = relayId
        self.label = label
        self.displayName = displayName
        self.country = country
        self.flag = flag
        self.privateKey = privateKey
        self.address = address
        self.serverPublicKey = serverPublicKey
        self.endpointHost = endpointHost
        self.endpointPort = endpointPort
        self.wsPath = wsPath
        self.hostHeader = hostHeader
        self.dns = dns
    }

    public static func fromDictionary(_ dict: [String: Any]?) -> WrgTunnelConfig? {
        guard let d = dict,
              let endpointHost = d["endpointHost"] as? String, !endpointHost.isEmpty,
              let privateKey = d["privateKey"] as? String, !privateKey.isEmpty,
              let serverPublicKey = d["serverPublicKey"] as? String, !serverPublicKey.isEmpty,
              let address = d["address"] as? String, !address.isEmpty else {
            return nil
        }
        return WrgTunnelConfig(
            relayId: (d["relayId"] as? NSNumber)?.intValue ?? 1,
            label: (d["label"] as? String) ?? "orange-wrg",
            displayName: (d["displayName"] as? String) ?? ((d["label"] as? String) ?? "Orange WRG"),
            country: (d["country"] as? String) ?? "CM",
            flag: (d["flag"] as? String) ?? "🇨🇲",
            privateKey: privateKey,
            address: address,
            serverPublicKey: serverPublicKey,
            endpointHost: endpointHost,
            endpointPort: (d["endpointPort"] as? NSNumber)?.intValue ?? 80,
            wsPath: ((d["wsPath"] as? String).flatMap { $0.isEmpty ? nil : $0 }) ?? "/wg",
            hostHeader: ((d["hostHeader"] as? String).flatMap { $0.isEmpty ? nil : $0 }) ?? endpointHost,
            dns: ((d["dns"] as? String).flatMap { $0.isEmpty ? nil : $0 }) ?? "1.1.1.1"
        )
    }
}

public struct VpnProfileConfig: Codable, Identifiable, Equatable {
    public var id: String
    public var label: String
    public var sourceFormat: String
    public var protocolMode: String
    public var sshhost: String
    public var port: Int
    public var sshuser: String
    public var sshpass: String
    public var front: String
    public var distribution: String
    public var backend: String
    public var payload: String
    public var fallbackHosts: [String]
    public var boost: SpeedBoostConfig
    public var udpConfig: UdpTunnelConfig
    public var wrgConfig: WrgTunnelConfig?
    public var expiresAt: Int64
    public var onlineCode: String?

    public init(
        id: String,
        label: String,
        sourceFormat: String,
        protocolMode: String = "ssh_payload",
        sshhost: String,
        port: Int,
        sshuser: String,
        sshpass: String,
        front: String,
        distribution: String,
        backend: String,
        payload: String,
        fallbackHosts: [String] = ["m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com"],
        boost: SpeedBoostConfig = SpeedBoostConfig(),
        udpConfig: UdpTunnelConfig = UdpTunnelConfig(),
        wrgConfig: WrgTunnelConfig? = nil,
        expiresAt: Int64 = 0,
        onlineCode: String? = nil
    ) {
        self.id = id
        self.label = label
        self.sourceFormat = sourceFormat
        self.protocolMode = protocolMode
        self.sshhost = sshhost
        self.port = port
        self.sshuser = sshuser
        self.sshpass = sshpass
        self.front = front
        self.distribution = distribution
        self.backend = backend
        self.payload = payload
        self.fallbackHosts = fallbackHosts
        self.boost = boost
        self.udpConfig = udpConfig
        self.wrgConfig = wrgConfig
        self.expiresAt = expiresAt
        self.onlineCode = onlineCode
    }

    enum CodingKeys: String, CodingKey {
        case id, label, sourceFormat, protocolMode, sshhost, port, sshuser, sshpass
        case front, distribution, backend, payload, fallbackHosts, boost, udpConfig, wrgConfig
        case expiresAt, onlineCode
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        label = try c.decode(String.self, forKey: .label)
        sourceFormat = try c.decode(String.self, forKey: .sourceFormat)
        let mode = try c.decodeIfPresent(String.self, forKey: .protocolMode) ?? "ssh_payload"
        protocolMode = mode
        sshhost = try c.decode(String.self, forKey: .sshhost)
        port = try c.decode(Int.self, forKey: .port)
        sshuser = try c.decode(String.self, forKey: .sshuser)
        sshpass = try c.decode(String.self, forKey: .sshpass)
        front = try c.decodeIfPresent(String.self, forKey: .front) ?? sshhost
        distribution = try c.decodeIfPresent(String.self, forKey: .distribution) ?? "d16l6nb4do0zu4.cloudfront.net"
        backend = try c.decodeIfPresent(String.self, forKey: .backend) ?? "crashlyticsreports-pa.googleapis.com"
        payload = try c.decodeIfPresent(String.self, forKey: .payload) ?? ""
        fallbackHosts = try c.decodeIfPresent([String].self, forKey: .fallbackHosts) ?? ["m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com"]
        boost = try c.decodeIfPresent(SpeedBoostConfig.self, forKey: .boost) ?? SpeedBoostConfig()
        let decodedUdp = try c.decodeIfPresent(UdpTunnelConfig.self, forKey: .udpConfig) ?? UdpTunnelConfig(enabled: mode != "ssh_payload", protocolMode: mode)
        udpConfig = (mode == "ssh_payload" || mode == "wrg") ? UdpTunnelConfig(enabled: false, protocolMode: mode, udpPort: decodedUdp.udpPort, portHopping: decodedUdp.portHopping, obfsType: decodedUdp.obfsType, obfsPassword: decodedUdp.obfsPassword, intervalSec: decodedUdp.intervalSec, bufferKb: decodedUdp.bufferKb, mtu: decodedUdp.mtu, upMbps: decodedUdp.upMbps, downMbps: decodedUdp.downMbps, badVpnPort: decodedUdp.badVpnPort, dnsUdpForward: decodedUdp.dnsUdpForward) : decodedUdp
        wrgConfig = try c.decodeIfPresent(WrgTunnelConfig.self, forKey: .wrgConfig)
        expiresAt = try c.decodeIfPresent(Int64.self, forKey: .expiresAt) ?? 0
        onlineCode = try c.decodeIfPresent(String.self, forKey: .onlineCode)
    }

    public func isExpired(nowMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> Bool {
        expiresAt > 0 && expiresAt <= nowMs
    }
}

public struct SmartServerNode: Codable, Identifiable, Equatable {
    public var id: String { key }
    public var key: String
    public var name: String
    public var city: String
    public var domain: String
    public var port: Int
    public var available: Bool
    public var reachable: Bool
    public var latency_ms: Double?
    public var jitter_ms: Double?
    public var stability_pct: Double
    public var mbps: Double?
    public var speed_score: Double
    public var quality_label: String
    public var recommended: Bool
    public var selection_reason: String
}

public struct AuthUserInfo: Codable, Equatable {
    public var id: Int
    public var username: String
    public var role: String
    public var dailyUsed: Int
    public var dailyLimit: Int
    public var retentionDays: Int
}

public struct AppSettings: Codable, Equatable {
    public var apiBaseUrl: String
    public var autoReconnect: Bool
    public var smartSelection: Bool
    public var speedBoostEnabled: Bool
    public var notificationsEnabled: Bool
    public var selectedServerKey: String
    public var activeProfileId: String?

    public init(
        apiBaseUrl: String = "https://votre-serveur.example.com",
        autoReconnect: Bool = true,
        smartSelection: Bool = true,
        speedBoostEnabled: Bool = true,
        notificationsEnabled: Bool = true,
        selectedServerKey: String = "auto",
        activeProfileId: String? = nil
    ) {
        self.apiBaseUrl = apiBaseUrl
        self.autoReconnect = autoReconnect
        self.smartSelection = smartSelection
        self.speedBoostEnabled = speedBoostEnabled
        self.notificationsEnabled = notificationsEnabled
        self.selectedServerKey = selectedServerKey
        self.activeProfileId = activeProfileId
    }
}

public struct TunnelMetrics: Codable, Equatable {
    public var connected: Bool
    public var statusText: String
    public var serverName: String
    public var sshHost: String
    public var protocolMode: String
    public var pingMs: Double
    public var downloadMbps: Double
    public var uploadMbps: Double
    public var rxBytes: UInt64
    public var txBytes: UInt64
    public var connectedAtMs: Int64
    public var failoverCount: Int

    public init(
        connected: Bool,
        statusText: String,
        serverName: String,
        sshHost: String,
        protocolMode: String = "ssh_payload",
        pingMs: Double,
        downloadMbps: Double,
        uploadMbps: Double,
        rxBytes: UInt64,
        txBytes: UInt64,
        connectedAtMs: Int64,
        failoverCount: Int
    ) {
        self.connected = connected
        self.statusText = statusText
        self.serverName = serverName
        self.sshHost = sshHost
        self.protocolMode = protocolMode
        self.pingMs = pingMs
        self.downloadMbps = downloadMbps
        self.uploadMbps = uploadMbps
        self.rxBytes = rxBytes
        self.txBytes = txBytes
        self.connectedAtMs = connectedAtMs
        self.failoverCount = failoverCount
    }

    enum CodingKeys: String, CodingKey {
        case connected, statusText, serverName, sshHost, protocolMode
        case pingMs, downloadMbps, uploadMbps, rxBytes, txBytes, connectedAtMs, failoverCount
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        connected = try c.decodeIfPresent(Bool.self, forKey: .connected) ?? false
        statusText = try c.decodeIfPresent(String.self, forKey: .statusText) ?? "Déconnecté"
        serverName = try c.decodeIfPresent(String.self, forKey: .serverName) ?? "Aucun"
        sshHost = try c.decodeIfPresent(String.self, forKey: .sshHost) ?? "—"
        protocolMode = try c.decodeIfPresent(String.self, forKey: .protocolMode) ?? "ssh_payload"
        pingMs = try c.decodeIfPresent(Double.self, forKey: .pingMs) ?? 0
        downloadMbps = try c.decodeIfPresent(Double.self, forKey: .downloadMbps) ?? 0
        uploadMbps = try c.decodeIfPresent(Double.self, forKey: .uploadMbps) ?? 0
        rxBytes = try c.decodeIfPresent(UInt64.self, forKey: .rxBytes) ?? 0
        txBytes = try c.decodeIfPresent(UInt64.self, forKey: .txBytes) ?? 0
        connectedAtMs = try c.decodeIfPresent(Int64.self, forKey: .connectedAtMs) ?? 0
        failoverCount = try c.decodeIfPresent(Int.self, forKey: .failoverCount) ?? 0
    }

    public static let idle = TunnelMetrics(
        connected: false,
        statusText: "Déconnecté",
        serverName: "Aucun",
        sshHost: "—",
        protocolMode: "ssh_payload",
        pingMs: 0,
        downloadMbps: 0,
        uploadMbps: 0,
        rxBytes: 0,
        txBytes: 0,
        connectedAtMs: 0,
        failoverCount: 0
    )
}
