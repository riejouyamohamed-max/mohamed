import Foundation
import Network

/// Sélection intelligente des serveurs Danael :
/// Ne confond jamais un ping faible avec un débit élevé :
/// Score = 55% débit réel (Mbps) + 25% stabilité/jitter + 20% latence.
public enum SmartServerSelector {

    public static func rank(_ nodes: [SmartServerNode]) -> [SmartServerNode] {
        let sorted = nodes.sorted { a, b in
            if a.available != b.available { return a.available && !b.available }
            return a.speed_score > b.speed_score
        }
        return sorted.enumerated().map { idx, n in
            var copy = n
            copy.recommended = (idx == 0 && n.available)
            return copy
        }
    }

    public static func pickFailoverHost(primary: String, fallbacks: [String]) async -> String {
        let candidates = ([primary] + fallbacks).filter { !$0.isEmpty }
        for host in candidates where host != primary {
            if await canConnectTcp(host: host, port: 80, timeoutSec: 2.5) {
                return host
            }
        }
        return primary
    }

    public static func canConnectTcp(host: String, port: UInt16, timeoutSec: Double = 2.5) async -> Bool {
        guard let nwPort = NWEndpoint.Port(rawValue: port) else { return false }
        return await withCheckedContinuation { continuation in
            let conn = NWConnection(host: NWEndpoint.Host(host), port: nwPort, using: .tcp)
            var finished = false
            let lock = NSLock()
            func finish(_ ok: Bool) {
                lock.lock()
                defer { lock.unlock() }
                guard !finished else { return }
                finished = true
                conn.cancel()
                continuation.resume(returning: ok)
            }
            conn.stateUpdateHandler = { state in
                switch state {
                case .ready: finish(true)
                case .failed, .cancelled: finish(false)
                default: break
                }
            }
            conn.start(queue: DispatchQueue.global(qos: .utility))
            DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + timeoutSec) {
                finish(false)
            }
        }
    }
}
