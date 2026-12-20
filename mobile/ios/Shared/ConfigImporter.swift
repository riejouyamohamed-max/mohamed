import Foundation

public enum ImportedVpnItem {
    case ready(VpnProfileConfig)
    case onlineToken(rawCode: String, serverUrl: String, expiresAt: Int64)
}

public enum ConfigImportError: LocalizedError {
    case emptyInput
    case invalidFormat(String)
    case expired

    public var errorDescription: String? {
        switch self {
        case .emptyInput: return "Contenu ou code vide."
        case .invalidFormat(let msg): return msg
        case .expired: return "Cette configuration a expiré (validité 4 jours dépassée)."
        }
    }
}

public enum ConfigImporter {
    private static let defaultDist = "d16l6nb4do0zu4.cloudfront.net"
    private static let defaultBackend = "crashlyticsreports-pa.googleapis.com"
    private static let defaultTemplate =
        "GET / HTTP/1.1[crlf]FoxNews.com;www.epicgames.com;us.shop.battle.net;unity3d.com;www.icloud.com;www.bing.com;www.samsung.com;store.nintendo.com.br;www.garena.com;n41-06-05.opera-mini.net[crlf]Host: {front}[crlf][crlf]" +
        "X / HTTP/1.1[crlf]FoxNews.com;www.epicgames.com;us.shop.battle.net;unity3d.com;www.icloud.com;www.bing.com;www.samsung.com;store.nintendo.com.br;www.garena.com;n41-06-05.opera-mini.net[crlf]Host: [host][crlf][crlf]" +
        "GET /tieme HTTP/1.1[crlf]Host: {distribution}[crlf]Backend: {backend}[crlf]Upgrade: websocket[crlf]Connection: Upgrade[crlf]User-agent:[ua][crlf][crlf]"

    public static func parse(_ rawInput: String) throws -> ImportedVpnItem {
        let text = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw ConfigImportError.emptyInput }

        if text.hasPrefix("ybvpn://online/") {
            let b64 = String(text.dropFirst("ybvpn://online/".count))
            let data = try decodeBase64Url(b64)
            guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                throw ConfigImportError.invalidFormat("Code online invalide.")
            }
            let exp = (json["expiresAt"] as? NSNumber)?.int64Value ?? 0
            if exp > 0 && exp <= nowMs() { throw ConfigImportError.expired }
            return .onlineToken(
                rawCode: text,
                serverUrl: (json["serverUrl"] as? String) ?? "",
                expiresAt: exp
            )
        }

        if text.hasPrefix("ybvpn://offline/") {
            let b64 = String(text.dropFirst("ybvpn://offline/".count))
            let data = try decodeBase64Url(b64)
            guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                throw ConfigImportError.invalidFormat("Code offline invalide.")
            }
            let exp = (json["expiresAt"] as? NSNumber)?.int64Value ?? 0
            if exp > 0 && exp <= nowMs() { throw ConfigImportError.expired }
            let sshhost = (json["sshhost"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "m.batch.com"
            let sshuser = (json["sshuser"] as? String) ?? ""
            let sshpass = (json["sshpass"] as? String) ?? ""
            guard !sshuser.isEmpty && !sshpass.isEmpty else {
                throw ConfigImportError.invalidFormat("Identifiants manquants dans le code offline.")
            }
            let mode = (json["protocolMode"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "ssh_payload"
            let udpCfg = UdpTunnelConfig.fromDictionary(json["udpConfig"] as? [String: Any], defaultMode: mode)
            let dist = (json["distribution"] as? String) ?? defaultDist
            let backend = (json["backend"] as? String) ?? defaultBackend
            let payload: String = {
                if let explicit = json["payload"] as? String {
                    return explicit
                }
                if mode == "udp_custom" || mode == "hysteria2" || mode == "hysteria1" {
                    return ""
                }
                return buildPayload(front: sshhost, dist: dist, backend: backend)
            }()
            let fallbacks = (json["fallbackHosts"] as? [String]) ?? [sshhost, "m.batch.com", "abessvpn.pagnol.xyz", "www.peddygist.com"]

            return .ready(
                VpnProfileConfig(
                    id: "offline-\(sshuser)-\(nowMs())",
                    label: (json["label"] as? String) ?? sshuser,
                    sourceFormat: "ybvpn-offline",
                    protocolMode: mode,
                    sshhost: sshhost,
                    port: (json["port"] as? NSNumber)?.intValue ?? 80,
                    sshuser: sshuser,
                    sshpass: sshpass,
                    front: (json["front"] as? String) ?? sshhost,
                    distribution: dist,
                    backend: backend,
                    payload: payload,
                    fallbackHosts: fallbacks,
                    udpConfig: udpCfg,
                    expiresAt: exp
                )
            )
        }

        if text.hasPrefix("udpcustom://") || text.hasPrefix("hysteria2://") || text.hasPrefix("hysteria://") {
            return .ready(try parseUdpUri(text))
        }

        if text.hasPrefix("darktunnel://") {
            let b64 = String(text.dropFirst("darktunnel://".count))
            guard let data = Data(base64Encoded: b64),
                  let root = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                throw ConfigImportError.invalidFormat("Fichier .dark illisible.")
            }
            let tunnel = root["sshTunnelConfig"] as? [String: Any] ?? [:]
            let ssh = tunnel["sshConfig"] as? [String: Any] ?? [:]
            let inj = tunnel["injectConfig"] as? [String: Any] ?? [:]
            let sshhost = (ssh["host"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "m.batch.com"
            let sshuser = (ssh["username"] as? String) ?? ""
            let sshpass = (ssh["password"] as? String) ?? ""
            guard !sshuser.isEmpty && !sshpass.isEmpty else {
                throw ConfigImportError.invalidFormat("Fichier .dark invalide : identifiants SSH manquants.")
            }
            let payload = (inj["payload"] as? String) ?? buildPayload(front: sshhost, dist: defaultDist, backend: defaultBackend)
            let hints = extractPayloadHints(payload)
            return .ready(
                VpnProfileConfig(
                    id: "dark-\(sshuser)-\(nowMs())",
                    label: (root["name"] as? String) ?? sshuser,
                    sourceFormat: "dark",
                    protocolMode: "ssh_payload",
                    sshhost: sshhost,
                    port: (ssh["port"] as? Int) ?? (inj["proxyPort"] as? Int) ?? 80,
                    sshuser: sshuser,
                    sshpass: sshpass,
                    front: (inj["proxyHost"] as? String) ?? hints.front ?? sshhost,
                    distribution: hints.dist ?? defaultDist,
                    backend: hints.backend ?? defaultBackend,
                    payload: payload,
                    udpConfig: UdpTunnelConfig(enabled: false, protocolMode: "ssh_payload"),
                    expiresAt: nowMs() + 4 * 86_400_000
                )
            )
        }

        if text.hasPrefix("NPVO1") {
            let jsonPart = String(text.dropFirst("NPVO1".count)).trimmingCharacters(in: .whitespacesAndNewlines)
            guard let data = jsonPart.data(using: .utf8),
                  let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let configs = root["configs"] as? [[String: Any]],
                  let cfg = configs.first,
                  let sc = cfg["sshConfig"] as? [String: Any] else {
                throw ConfigImportError.invalidFormat("Fichier .npvs invalide.")
            }
            let sshhost = decodeNpvsField(sc["sshHost"] as? String ?? "").ifEmpty("m.batch.com")
            let sshuser = decodeNpvsField(sc["sshUsername"] as? String ?? "")
            let sshpass = decodeNpvsField(sc["sshPassword"] as? String ?? "")
            let payload = decodeNpvsField(sc["payload"] as? String ?? "").ifEmpty(buildPayload(front: sshhost, dist: defaultDist, backend: defaultBackend))
            guard !sshuser.isEmpty && !sshpass.isEmpty else {
                throw ConfigImportError.invalidFormat("Fichier .npvs invalide : identifiants SSH manquants.")
            }
            let hints = extractPayloadHints(payload)
            return .ready(
                VpnProfileConfig(
                    id: "npvs-\(sshuser)-\(nowMs())",
                    label: (cfg["name"] as? String) ?? decodeNpvsField(sc["remarks"] as? String ?? "").ifEmpty(sshuser),
                    sourceFormat: "npvs",
                    protocolMode: "ssh_payload",
                    sshhost: sshhost,
                    port: (sc["sshPort"] as? Int) ?? 80,
                    sshuser: sshuser,
                    sshpass: sshpass,
                    front: hints.front ?? sshhost,
                    distribution: hints.dist ?? defaultDist,
                    backend: hints.backend ?? defaultBackend,
                    payload: payload,
                    udpConfig: UdpTunnelConfig(enabled: false, protocolMode: "ssh_payload"),
                    expiresAt: nowMs() + 4 * 86_400_000
                )
            )
        }

        if text.hasPrefix("wrg://") {
            let b64 = String(text.dropFirst("wrg://".count))
            let data = try decodeBase64Url(b64)
            guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let wrg = WrgTunnelConfig.fromDictionary(json) else {
                throw ConfigImportError.invalidFormat("URI wrg:// invalide.")
            }
            let accName = ((json["name"] as? String).flatMap { $0.isEmpty ? nil : $0 }) ?? "orange-wrg"
            return .ready(
                VpnProfileConfig(
                    id: "wrg-\(wrg.relayId)-\(nowMs())",
                    label: "Orange WRG · \(wrg.flag) \(wrg.displayName)",
                    sourceFormat: "wrg-uri",
                    protocolMode: "wrg",
                    sshhost: wrg.endpointHost,
                    port: wrg.endpointPort,
                    sshuser: accName,
                    sshpass: "wrg-wireguard-ws",
                    front: wrg.hostHeader,
                    distribution: wrg.endpointHost,
                    backend: wrg.wsPath,
                    payload: "",
                    fallbackHosts: [wrg.endpointHost],
                    udpConfig: UdpTunnelConfig(enabled: false, protocolMode: "wrg"),
                    wrgConfig: wrg,
                    expiresAt: nowMs() + 4 * 86_400_000
                )
            )
        }

        if text.hasPrefix("{") && (text.contains("\"wgs\"") || text.contains("\"wg\"") || text.contains("\"WRG\"")) {
            guard let data = text.data(using: .utf8),
                  let root = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                throw ConfigImportError.invalidFormat("JSON WRG invalide.")
            }
            let wgsArr = (root["wgs"] as? [[String: Any]]) ?? []
            let wrg = wgsArr.compactMap { WrgTunnelConfig.fromDictionary($0) }.first
                ?? WrgTunnelConfig.fromDictionary(root["wg"] as? [String: Any])
            guard let primaryWrg = wrg else {
                throw ConfigImportError.invalidFormat("Aucun relais WRG valide dans le JSON.")
            }
            let accName = ((root["name"] as? String).flatMap { $0.isEmpty ? nil : $0 }) ?? "orange-wrg"
            let fallbacks = Array(Set(wgsArr.compactMap { $0["endpointHost"] as? String }.filter { !$0.isEmpty } + [primaryWrg.endpointHost]))
            return .ready(
                VpnProfileConfig(
                    id: "wrg-json-\(primaryWrg.relayId)-\(nowMs())",
                    label: "Orange WRG · \(primaryWrg.flag) \(primaryWrg.displayName) (\(accName))",
                    sourceFormat: "wrg-json",
                    protocolMode: "wrg",
                    sshhost: primaryWrg.endpointHost,
                    port: primaryWrg.endpointPort,
                    sshuser: accName,
                    sshpass: "wrg-wireguard-ws",
                    front: primaryWrg.hostHeader,
                    distribution: primaryWrg.endpointHost,
                    backend: primaryWrg.wsPath,
                    payload: "",
                    fallbackHosts: fallbacks,
                    udpConfig: UdpTunnelConfig(enabled: false, protocolMode: "wrg"),
                    wrgConfig: primaryWrg,
                    expiresAt: nowMs() + 4 * 86_400_000
                )
            )
        }

        throw ConfigImportError.invalidFormat("Format inconnu (.npvs, .dark, wrg://, JSON WRG, udpcustom://, hysteria2:// ou ybvpn:// attendu).")
    }

    private static func parseUdpUri(_ text: String) throws -> VpnProfileConfig {
        let schemeEnd = text.range(of: "://")!
        let scheme = String(text[..<schemeEnd.lowerBound]).lowercased()
        var rest = String(text[schemeEnd.upperBound...])

        var label = ""
        if let hashIdx = rest.firstIndex(of: "#") {
            let rawFrag = String(rest[rest.index(after: hashIdx)...])
            label = rawFrag.removingPercentEncoding ?? rawFrag
            rest = String(rest[..<hashIdx])
        }

        var queryMap: [String: String] = [:]
        if let qIdx = rest.firstIndex(of: "?") {
            let queryStr = String(rest[rest.index(after: qIdx)...])
            rest = String(rest[..<qIdx])
            for pair in queryStr.split(separator: "&") {
                let parts = pair.split(separator: "=", maxSplits: 1).map(String.init)
                let k = (parts.first ?? "").lowercased()
                let v = (parts.count > 1 ? parts[1] : "").removingPercentEncoding ?? (parts.count > 1 ? parts[1] : "")
                if !k.isEmpty { queryMap[k] = v }
            }
        }

        var user = ""
        var pass = ""
        var hostPort = rest
        if let atIdx = rest.firstIndex(of: "@") {
            let creds = String(rest[..<atIdx])
            hostPort = String(rest[rest.index(after: atIdx)...])
            if let colonIdx = creds.firstIndex(of: ":") {
                user = String(creds[..<colonIdx]).removingPercentEncoding ?? String(creds[..<colonIdx])
                pass = String(creds[creds.index(after: colonIdx)...]).removingPercentEncoding ?? String(creds[creds.index(after: colonIdx)...])
            } else {
                let decoded = creds.removingPercentEncoding ?? creds
                user = decoded
                pass = decoded
            }
        }

        var host = hostPort
        var udpPort = scheme == "udpcustom" ? 41234 : 443
        var hopping = ""
        if let commaIdx = hostPort.firstIndex(of: ",") {
            let basePart = String(hostPort[..<commaIdx])
            let hopPart = String(hostPort[hostPort.index(after: commaIdx)...])
            hopping = hopPart
            if let colonIdx = basePart.lastIndex(of: ":") {
                host = String(basePart[..<colonIdx])
                udpPort = Int(basePart[basePart.index(after: colonIdx)...]) ?? udpPort
            } else {
                host = basePart
            }
        } else if let colonIdx = hostPort.lastIndex(of: ":") {
            host = String(hostPort[..<colonIdx])
            udpPort = Int(hostPort[hostPort.index(after: colonIdx)...]) ?? udpPort
        }

        host = host.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !host.isEmpty else {
            throw ConfigImportError.invalidFormat("Adresse serveur UDP manquante.")
        }

        if let authParam = queryMap["auth"], pass.isEmpty { pass = authParam }
        if user.isEmpty { user = "yb_udp" }
        if pass.isEmpty { pass = user }
        if !hopping.isEmpty, queryMap["mport"] == nil { queryMap["mport"] = hopping }

        let mode = scheme == "udpcustom" ? "udp_custom" : (scheme == "hysteria2" ? "hysteria2" : "hysteria1")
        let obfsType = queryMap["obfs"] ?? "none"
        let obfsPass = queryMap["obfs-password"] ?? queryMap["obfsparam"] ?? ""
        let intervalSec = Int(queryMap["interval"] ?? "5") ?? 5
        let bufferKb = Int(queryMap["buffer"] ?? "512") ?? 512
        let mtu = Int(queryMap["mtu"] ?? "1360") ?? 1360
        let upMbps = Int((queryMap["upmbps"] ?? queryMap["up"] ?? "50").filter { $0.isNumber }) ?? 50
        let downMbps = Int((queryMap["downmbps"] ?? queryMap["down"] ?? "150").filter { $0.isNumber }) ?? 150
        let sshPort = Int(queryMap["sshport"] ?? "80") ?? 80
        let dnsForward = (queryMap["dns"] ?? "1") != "0"

        return VpnProfileConfig(
            id: "\(mode)-\(user)-\(nowMs())",
            label: label.isEmpty ? "UDP \(host)" : label,
            sourceFormat: scheme,
            protocolMode: mode,
            sshhost: host,
            port: sshPort,
            sshuser: user,
            sshpass: pass,
            front: host,
            distribution: defaultDist,
            backend: defaultBackend,
            payload: "",
            fallbackHosts: [host, "m.batch.com", "abessvpn.pagnol.xyz"],
            udpConfig: UdpTunnelConfig(
                enabled: true,
                protocolMode: mode,
                udpPort: udpPort,
                portHopping: queryMap["mport"] ?? "\(udpPort)-\(udpPort + 88)",
                obfsType: obfsType,
                obfsPassword: obfsPass,
                intervalSec: intervalSec,
                bufferKb: bufferKb,
                mtu: mtu,
                upMbps: upMbps,
                downMbps: downMbps,
                badVpnPort: 7300,
                dnsUdpForward: dnsForward
            ),
            expiresAt: nowMs() + 4 * 86_400_000
        )
    }

    private static func nowMs() -> Int64 {
        Int64(Date().timeIntervalSince1970 * 1000)
    }

    private static func decodeBase64Url(_ str: String) throws -> Data {
        var b64 = str.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        let rem = b64.count % 4
        if rem > 0 { b64 += String(repeating: "=", count: 4 - rem) }
        guard let data = Data(base64Encoded: b64) else {
            throw ConfigImportError.invalidFormat("Encodage Base64URL invalide.")
        }
        return data
    }

    private static func decodeNpvsField(_ val: String) -> String {
        let trimmed = val.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("npvs1:") {
            let b64 = String(trimmed.dropFirst("npvs1:".count))
            if let data = Data(base64Encoded: b64), let s = String(data: data, encoding: .utf8) {
                return s
            }
        }
        return trimmed
    }

    private static func buildPayload(front: String, dist: String, backend: String) -> String {
        defaultTemplate
            .replacingOccurrences(of: "{front}", with: front)
            .replacingOccurrences(of: "{distribution}", with: dist)
            .replacingOccurrences(of: "{backend}", with: backend)
    }

    private static func extractPayloadHints(_ payload: String) -> (front: String?, dist: String?, backend: String?) {
        func matchFirst(_ pattern: String) -> String? {
            guard let rx = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return nil }
            let ns = payload as NSString
            guard let m = rx.firstMatch(in: payload, range: NSRange(location: 0, length: ns.length)), m.numberOfRanges > 1 else {
                return nil
            }
            return ns.substring(with: m.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return (
            matchFirst("Host:\\s*([^\\r\\n\\[]+)\\[crlf\\]\\[crlf\\]"),
            matchFirst("Host:\\s*([a-z0-9.-]+\\.cloudfront\\.net)"),
            matchFirst("Backend:\\s*([^\\r\\n\\[]+)")
        )
    }
}

private extension String {
    func ifEmpty(_ fallback: String) -> String {
        isEmpty ? fallback : self
    }
}
