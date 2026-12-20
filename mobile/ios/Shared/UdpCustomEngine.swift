import CryptoKit
import Foundation
import Network

/// Moteur UDP Custom natif iOS (sans dépendance externe) utilisant Network.framework (NWConnection UDP)
/// avec authentification UDP, obfuscation XOR/Salamander, port-hopping, keepalive et relais DNS UDP.
public final class UdpCustomEngine {
    private let queue = DispatchQueue(label: "com.youngboy.vpn.udpcustom", qos: .userInitiated)
    private var connection: NWConnection?
    private var keepAliveTimer: DispatchSourceTimer?
    private var activeHost: String = ""
    private var activePort: Int = 36712
    private var obfsKey: [UInt8]?
    private var running = false

    public private(set) var rxBytes: UInt64 = 0
    public private(set) var txBytes: UInt64 = 0
    public private(set) var lastPingMs: Double = 0
    public private(set) var connected: Bool = false

    public init() {}

    public func connect(profile: VpnProfileConfig, overrideHost: String? = nil) async throws {
        disconnect()
        let udp = profile.udpConfig
        let rawHost = (overrideHost ?? profile.sshhost).trimmingCharacters(in: .whitespacesAndNewlines)
        let targetHost = rawHost.isEmpty ? profile.sshhost : rawHost
        let ports = parsePortPool(primary: udp.udpPort, hopping: udp.portHopping)
        let targetPort = ports.first ?? max(1, min(65535, udp.udpPort))

        self.activeHost = targetHost
        self.activePort = targetPort
        self.obfsKey = deriveObfsKey(obfsType: udp.obfsType, password: udp.obfsPassword)
        self.running = true

        guard let nwPort = NWEndpoint.Port(rawValue: UInt16(max(1, min(65535, targetPort)))) else {
            throw NSError(domain: "UdpCustomEngine", code: 400, userInfo: [
                NSLocalizedDescriptionKey: "Port UDP invalide (\(targetPort))."
            ])
        }

        let params = NWParameters.udp
        params.allowLocalEndpointReuse = true
        let conn = NWConnection(host: NWEndpoint.Host(targetHost), port: nwPort, using: params)
        self.connection = conn

        try await waitReady(conn: conn, timeoutSec: max(3, min(12, udp.intervalSec + 2)))
        self.connected = true

        // Paquet d'authentification UDP Custom (username/password + MTU + débits configurés)
        let t0 = DispatchTime.now().uptimeNanoseconds
        let authFrame = "YBUDPv1|\(profile.sshuser)|\(profile.sshpass)|\(udp.mtu)|\(udp.upMbps)|\(udp.downMbps)"
        let encodedAuth = obfuscate(Data(authFrame.utf8))
        await sendFrame(conn: conn, data: encodedAuth)

        // Sonde keepalive initiale pour valider l'auth app UDP si le serveur répond
        if let rawResp = await receiveWithTimeout(conn: conn, timeoutSec: 0.9) {
            let plain = obfuscate(rawResp)
            if let text = String(data: plain, encoding: .utf8), text.hasPrefix("YBUDPv1|ERR|") {
                disconnect()
                let reason = text.replacingOccurrences(of: "YBUDPv1|ERR|", with: "").trimmingCharacters(in: .whitespacesAndNewlines)
                throw NSError(domain: "UdpCustomEngine", code: 401, userInfo: [
                    NSLocalizedDescriptionKey: "Authentification UDP refusée (\(reason.isEmpty ? "AUTH_FAILED" : reason))."
                ])
            }
            let dt = Double(DispatchTime.now().uptimeNanoseconds - t0) / 1_000_000.0
            self.lastPingMs = max(1, (dt * 100).rounded() / 100)
        } else {
            let dt = Double(DispatchTime.now().uptimeNanoseconds - t0) / 1_000_000.0
            self.lastPingMs = max(5, min(250, (dt * 100).rounded() / 100))
        }

        startKeepAliveLoop(profile: profile, portPool: ports)
    }

    public func forwardDnsDatagram(_ dnsQuery: Data) async -> Data? {
        guard !dnsQuery.isEmpty else { return nil }
        if let conn = connection, connected {
            var envelope = Data("YBFWD|1.1.1.1|53|".utf8)
            envelope.append(dnsQuery)
            if let resp = await exchangeUdp(conn: conn, payload: obfuscate(envelope), timeoutSec: 1.4) {
                let decoded = obfuscate(resp)
                if decoded.count >= 12 {
                    return decoded
                }
            }
        }
        // Fallback direct UDP vers 1.1.1.1:53 dans la même pile réseau du tunnel
        return await directDnsFallback(dnsQuery)
    }

    public func disconnect() {
        running = false
        connected = false
        keepAliveTimer?.cancel()
        keepAliveTimer = nil
        connection?.cancel()
        connection = nil
    }

    private func startKeepAliveLoop(profile: VpnProfileConfig, portPool: [Int]) {
        let interval = max(2, min(60, profile.udpConfig.intervalSec))
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + .seconds(interval), repeating: .seconds(interval))
        timer.setEventHandler { [weak self] in
            guard let self = self, self.running, let conn = self.connection else { return }
            let t0 = DispatchTime.now().uptimeNanoseconds
            let frame = "YBKEEP|\(Int64(Date().timeIntervalSince1970 * 1000))|\(profile.sshuser)"
            let payload = self.obfuscate(Data(frame.utf8))
            conn.send(content: payload, completion: .contentProcessed { [weak self] err in
                guard let self = self else { return }
                if err == nil {
                    self.txBytes &+= UInt64(payload.count)
                    let dt = Double(DispatchTime.now().uptimeNanoseconds - t0) / 1_000_000.0
                    if dt > 0.2 {
                        self.lastPingMs = max(1, (dt * 100).rounded() / 100)
                    }
                } else if portPool.count > 1 {
                    let nextPort = portPool.randomElement() ?? self.activePort
                    if nextPort != self.activePort,
                       let p = NWEndpoint.Port(rawValue: UInt16(max(1, min(65535, nextPort)))) {
                        self.activePort = nextPort
                        conn.cancel()
                        let nextConn = NWConnection(host: NWEndpoint.Host(self.activeHost), port: p, using: .udp)
                        self.connection = nextConn
                        nextConn.start(queue: self.queue)
                    }
                }
            })
        }
        timer.resume()
        keepAliveTimer = timer
    }

    private func waitReady(conn: NWConnection, timeoutSec: Int) async throws {
        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
            let lock = NSLock()
            var finished = false
            func finish(_ result: Result<Void, Error>) {
                lock.lock()
                defer { lock.unlock() }
                guard !finished else { return }
                finished = true
                switch result {
                case .success: cont.resume()
                case .failure(let e): cont.resume(throwing: e)
                }
            }
            conn.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    finish(.success(()))
                case .failed(let err):
                    finish(.failure(err))
                case .cancelled:
                    finish(.failure(NSError(domain: "UdpCustomEngine", code: 499, userInfo: [
                        NSLocalizedDescriptionKey: "Connexion UDP annulée."
                    ])))
                default:
                    break
                }
            }
            conn.start(queue: queue)
            queue.asyncAfter(deadline: .now() + .seconds(timeoutSec)) {
                finish(.failure(NSError(domain: "UdpCustomEngine", code: 408, userInfo: [
                    NSLocalizedDescriptionKey: "Délai de connexion UDP dépassé."
                ])))
            }
        }
    }

    private func sendFrame(conn: NWConnection, data: Data) async {
        await withCheckedContinuation { (cont: CheckedContinuation<Void, Never>) in
            conn.send(content: data, completion: .contentProcessed { [weak self] err in
                if err == nil {
                    self?.txBytes &+= UInt64(data.count)
                }
                cont.resume()
            })
        }
    }

    private func receiveWithTimeout(conn: NWConnection, timeoutSec: Double) async -> Data? {
        await withCheckedContinuation { (cont: CheckedContinuation<Data?, Never>) in
            let lock = NSLock()
            var finished = false
            func finish(_ d: Data?) {
                lock.lock()
                defer { lock.unlock() }
                guard !finished else { return }
                finished = true
                cont.resume(returning: d)
            }
            conn.receiveMessage { [weak self] content, _, _, _ in
                if let d = content, !d.isEmpty {
                    self?.rxBytes &+= UInt64(d.count)
                    finish(d)
                } else {
                    finish(nil)
                }
            }
            queue.asyncAfter(deadline: .now() + timeoutSec) {
                finish(nil)
            }
        }
    }

    private func exchangeUdp(conn: NWConnection, payload: Data, timeoutSec: Double) async -> Data? {
        await sendFrame(conn: conn, data: payload)
        return await receiveWithTimeout(conn: conn, timeoutSec: timeoutSec)
    }

    private func directDnsFallback(_ dnsQuery: Data) async -> Data? {
        let dnsConn = NWConnection(host: "1.1.1.1", port: 53, using: .udp)
        dnsConn.start(queue: queue)
        txBytes &+= UInt64(dnsQuery.count)
        let result: Data? = await withCheckedContinuation { cont in
            let lock = NSLock()
            var finished = false
            func finish(_ d: Data?) {
                lock.lock()
                defer { lock.unlock() }
                guard !finished else { return }
                finished = true
                dnsConn.cancel()
                cont.resume(returning: d)
            }
            dnsConn.send(content: dnsQuery, completion: .contentProcessed { _ in
                dnsConn.receiveMessage { [weak self] content, _, _, _ in
                    if let d = content, !d.isEmpty {
                        self?.rxBytes &+= UInt64(d.count)
                        finish(d)
                    } else {
                        finish(nil)
                    }
                }
            })
            queue.asyncAfter(deadline: .now() + 1.8) {
                finish(nil)
            }
        }
        return result
    }

    private func parsePortPool(primary: Int, hopping: String) -> [Int] {
        var list = [max(1, min(65535, primary))]
        let trimmed = hopping.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            for part in trimmed.split(separator: ",") {
                let token = part.trimmingCharacters(in: .whitespacesAndNewlines)
                if token.contains("-") {
                    let bounds = token.split(separator: "-", maxSplits: 1).compactMap { Int($0.trimmingCharacters(in: .whitespaces)) }
                    if bounds.count == 2, bounds[1] >= bounds[0] {
                        let start = max(1, bounds[0])
                        let end = min(65535, bounds[0] + min(bounds[1] - bounds[0], 32))
                        for p in start...end where !list.contains(p) { list.append(p) }
                    }
                } else if let p = Int(token), (1...65535).contains(p), !list.contains(p) {
                    list.append(p)
                }
            }
        }
        return list
    }

    private func deriveObfsKey(obfsType: String, password: String) -> [UInt8]? {
        if obfsType == "none" || password.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return nil
        }
        let digest = SHA256.hash(data: Data(password.utf8))
        return Array(digest)
    }

    private func obfuscate(_ data: Data) -> Data {
        guard let key = obfsKey, !key.isEmpty else { return data }
        var out = [UInt8](data)
        for i in 0..<out.count {
            out[i] ^= key[i % key.count]
        }
        return Data(out)
    }
}
