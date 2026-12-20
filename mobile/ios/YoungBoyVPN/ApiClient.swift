import Foundation

public enum ApiClientError: LocalizedError {
    case invalidUrl
    case serverError(Int, String)

    public var errorDescription: String? {
        switch self {
        case .invalidUrl: return "URL serveur invalide."
        case .serverError(_, let msg): return msg
        }
    }
}

public final class ApiClient {
    private let settingsProvider: () -> AppSettings
    private let tokenProvider: () -> String?

    public init(settingsProvider: @escaping () -> AppSettings, tokenProvider: @escaping () -> String?) {
        self.settingsProvider = settingsProvider
        self.tokenProvider = tokenProvider
    }

    private func makeRequest(path: String, method: String = "GET", body: [String: Any]? = nil) throws -> URLRequest {
        let base = settingsProvider().apiBaseUrl.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: "\(base)\(path)") else { throw ApiClientError.invalidUrl }
        var req = URLRequest(url: url, timeoutInterval: 25)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let tok = tokenProvider(), !tok.isEmpty {
            req.setValue("Bearer \(tok)", forHTTPHeaderField: "Authorization")
        }
        if let body = body {
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        return req
    }

    private func sendJson(_ req: URLRequest) async throws -> [String: Any] {
        let (data, resp) = try await URLSession.shared.data(for: req)
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 500
        let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        if !(200...299).contains(status) {
            let msg = (obj["detail"] as? String) ?? (obj["error"] as? String) ?? "Erreur serveur (\(status))"
            throw ApiClientError.serverError(status, msg)
        }
        return obj
    }

    public func login(username: String, password: String) async throws -> (String, AuthUserInfo) {
        let req = try makeRequest(path: "/api/vpn/auth/login", method: "POST", body: [
            "username": username.trimmingCharacters(in: .whitespacesAndNewlines),
            "password": password
        ])
        let obj = try await sendJson(req)
        guard let token = obj["token"] as? String,
              let user = obj["user"] as? [String: Any] else {
            throw ApiClientError.serverError(500, "Réponse d'authentification invalide.")
        }
        let quota = obj["quota"] as? [String: Any] ?? [:]
        let info = AuthUserInfo(
            id: (user["id"] as? Int) ?? 0,
            username: (user["username"] as? String) ?? username,
            role: (user["role"] as? String) ?? "public",
            dailyUsed: (quota["dailyUsed"] as? Int) ?? 0,
            dailyLimit: (quota["dailyLimit"] as? Int) ?? 0,
            retentionDays: (quota["retentionDays"] as? Int) ?? 4
        )
        return (token, info)
    }

    public func fetchServers(forceBenchmark: Bool = false) async throws -> [SmartServerNode] {
        let req = forceBenchmark
            ? try makeRequest(path: "/api/vpn/servers/benchmark", method: "POST", body: [:])
            : try makeRequest(path: "/api/vpn/servers?refresh=0")
        let (data, resp) = try await URLSession.shared.data(for: req)
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 500
        guard (200...299).contains(status) else {
            throw ApiClientError.serverError(status, "Impossible de récupérer la liste des serveurs.")
        }
        struct ServerListResp: Decodable { let servers: [SmartServerNode] }
        let decoded = try JSONDecoder().decode(ServerListResp.self, from: data)
        return SmartServerSelector.rank(decoded.servers)
    }

    public func fetchProfiles() async throws -> [VpnProfileConfig] {
        let req = try makeRequest(path: "/api/vpn/profiles")
        let obj = try await sendJson(req)
        var list: [VpnProfileConfig] = []

        if let arr = obj["profiles"] as? [[String: Any]] {
            for item in arr {
                let rawId = item["id"]
                let idStr: String = {
                    if let s = rawId as? String, !s.isEmpty { return s }
                    if let n = rawId as? NSNumber { return n.stringValue }
                    return UUID().uuidString
                }()
                let user = item["sshuser"] as? String ?? ""
                let pass = item["sshpass"] as? String ?? ""
                guard !user.isEmpty && !pass.isEmpty else { continue }
                list.append(
                    VpnProfileConfig(
                        id: "api-\(idStr)",
                        label: (item["label"] as? String) ?? user,
                        sourceFormat: "api",
                        protocolMode: "ssh_payload",
                        sshhost: (item["sshhost"] as? String) ?? "m.batch.com",
                        port: (item["port"] as? NSNumber)?.intValue ?? 80,
                        sshuser: user,
                        sshpass: pass,
                        front: (item["front"] as? String) ?? "m.batch.com",
                        distribution: (item["distribution"] as? String) ?? "d16l6nb4do0zu4.cloudfront.net",
                        backend: (item["backend"] as? String) ?? "crashlyticsreports-pa.googleapis.com",
                        payload: (item["payload"] as? String) ?? "",
                        fallbackHosts: (item["fallbackHosts"] as? [String]) ?? ["m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com"],
                        udpConfig: UdpTunnelConfig(enabled: false, protocolMode: "ssh_payload"),
                        expiresAt: (item["expires"] as? NSNumber)?.int64Value ?? 0
                    )
                )
            }
        }

        if let udpArr = obj["udpServers"] as? [[String: Any]] {
            for (idx, item) in udpArr.enumerated() {
                let rawId = item["id"]
                let idStr: String = {
                    if let s = rawId as? String, !s.isEmpty { return s }
                    if let n = rawId as? NSNumber { return n.stringValue }
                    return "\(idx)"
                }()
                let user = item["sshuser"] as? String ?? ""
                let pass = item["sshpass"] as? String ?? ""
                guard !user.isEmpty && !pass.isEmpty else { continue }
                let uMode = (item["protocolMode"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "udp_custom"
                var udpCfg = UdpTunnelConfig.fromDictionary(item["udpConfig"] as? [String: Any], defaultMode: uMode)
                udpCfg.enabled = true
                udpCfg.protocolMode = uMode
                list.append(
                    VpnProfileConfig(
                        id: "udp-srv-\(idStr)",
                        label: (item["label"] as? String) ?? "UDP App (\(user))",
                        sourceFormat: "api",
                        protocolMode: uMode,
                        sshhost: (item["sshhost"] as? String) ?? "",
                        port: (item["port"] as? NSNumber)?.intValue ?? udpCfg.udpPort,
                        sshuser: user,
                        sshpass: pass,
                        front: (item["front"] as? String) ?? (item["sshhost"] as? String ?? ""),
                        distribution: (item["distribution"] as? String) ?? "d16l6nb4do0zu4.cloudfront.net",
                        backend: (item["backend"] as? String) ?? "crashlyticsreports-pa.googleapis.com",
                        payload: "",
                        fallbackHosts: (item["fallbackHosts"] as? [String]) ?? ["m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com"],
                        udpConfig: udpCfg,
                        expiresAt: (item["expiresAt"] as? NSNumber)?.int64Value ?? 0
                    )
                )
            }
        }

        return list
    }

    public func saveCustomServer(_ profile: VpnProfileConfig) async throws {
        let body: [String: Any] = [
            "label": profile.label,
            "host": profile.sshhost,
            "protocolMode": profile.protocolMode,
            "username": profile.sshuser,
            "password": profile.sshpass,
            "sshPort": profile.port,
            "udpPort": profile.udpConfig.udpPort,
            "portHopping": profile.udpConfig.portHopping,
            "obfsType": profile.udpConfig.obfsType,
            "obfsPassword": profile.udpConfig.obfsPassword,
            "intervalSec": profile.udpConfig.intervalSec,
            "bufferKb": profile.udpConfig.bufferKb,
            "mtu": profile.udpConfig.mtu,
            "upMbps": profile.udpConfig.upMbps,
            "downMbps": profile.udpConfig.downMbps,
            "badVpnPort": profile.udpConfig.badVpnPort,
            "dnsUdpForward": profile.udpConfig.dnsUdpForward
        ]
        let req = try makeRequest(path: "/api/vpn/custom-server", method: "POST", body: body)
        _ = try await sendJson(req)
    }

    public func resolveOnlineCode(_ code: String) async throws -> VpnProfileConfig {
        let req = try makeRequest(path: "/api/vpn/codes/resolve", method: "POST", body: ["code": code])
        let obj = try await sendJson(req)
        guard let cfg = obj["config"] as? [String: Any],
              let sshuser = cfg["sshuser"] as? String,
              let sshpass = cfg["sshpass"] as? String else {
            throw ApiClientError.serverError(400, "Configuration online invalide.")
        }
        let mode = (cfg["protocolMode"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "ssh_payload"
        let udpCfg = UdpTunnelConfig.fromDictionary(cfg["udpConfig"] as? [String: Any], defaultMode: mode)
        return VpnProfileConfig(
            id: "online-\(cfg["id"] ?? Int64(Date().timeIntervalSince1970 * 1000))",
            label: (cfg["label"] as? String) ?? sshuser,
            sourceFormat: "ybvpn-online",
            protocolMode: mode,
            sshhost: (cfg["sshhost"] as? String) ?? "m.batch.com",
            port: (cfg["port"] as? NSNumber)?.intValue ?? 80,
            sshuser: sshuser,
            sshpass: sshpass,
            front: (cfg["front"] as? String) ?? "m.batch.com",
            distribution: (cfg["distribution"] as? String) ?? "d16l6nb4do0zu4.cloudfront.net",
            backend: (cfg["backend"] as? String) ?? "crashlyticsreports-pa.googleapis.com",
            payload: (cfg["payload"] as? String) ?? "",
            fallbackHosts: (cfg["fallbackHosts"] as? [String]) ?? ["m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com"],
            udpConfig: udpCfg,
            expiresAt: (cfg["expiresAt"] as? NSNumber)?.int64Value ?? 0,
            onlineCode: code
        )
    }

    public func sendTelemetry(
        sessionId: String,
        serverName: String,
        sshUsername: String? = nil,
        metrics: TunnelMetrics,
        boostEnabled: Bool
    ) async {
        guard let tok = tokenProvider(), !tok.isEmpty else { return }
        var body: [String: Any] = [
            "sessionId": sessionId,
            "platform": "ios",
            "deviceName": "iPhone/iPad",
            "appVersion": "2.0.0",
            "serverKey": serverName,
            "serverName": serverName,
            "sshHost": metrics.sshHost,
            "protocolMode": metrics.protocolMode,
            "status": metrics.connected ? "connected" : "disconnected",
            "pingMs": metrics.pingMs,
            "downloadMbps": metrics.downloadMbps,
            "uploadMbps": metrics.uploadMbps,
            "rxBytes": metrics.rxBytes,
            "txBytes": metrics.txBytes,
            "failoverCount": metrics.failoverCount,
            "boostEnabled": boostEnabled,
            "connectedAt": metrics.connectedAtMs
        ]
        if let u = sshUsername, !u.isEmpty {
            body["sshUsername"] = u
        }
        if let req = try? makeRequest(path: "/api/vpn/connect-telemetry", method: "POST", body: body) {
            _ = try? await URLSession.shared.data(for: req)
        }
    }
}
