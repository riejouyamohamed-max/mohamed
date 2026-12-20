import Foundation

public struct LogEntry: Equatable {
    public let ts: Int64
    public let level: String   // "D", "I", "W", "E"
    public let msg: String

    public var timeString: String {
        let f = DateFormatter()
        f.dateFormat = "HH:mm:ss"
        return f.string(from: Date(timeIntervalSince1970: Double(ts) / 1000.0))
    }
}

/// Journal réel partagé entre l'app et l'extension Packet Tunnel (fichier dans l'App Group).
/// Ne lève jamais d'erreur, n'écrit jamais les mots de passe SSH, n'est jamais bloquant (écriture asynchrone).
public enum TunnelLog {
    private static let queue = DispatchQueue(label: "com.youngboy.vpn.tunnellog", qos: .utility)
    private static let maxBytes = 256 * 1024
    private static let keepLines = 400
    private static let recordSep = "\u{1E}"

    private static let fileURL: URL = {
        let fm = FileManager.default
        let base = fm.containerURL(forSecurityApplicationGroupIdentifier: "group.com.youngboy.vpn")
            ?? fm.urls(for: .cachesDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSTemporaryDirectory())
        return base.appendingPathComponent("tunnel.log")
    }()

    public static func d(_ msg: String) { write("D", msg) }
    public static func i(_ msg: String) { write("I", msg) }
    public static func w(_ msg: String) { write("W", msg) }
    public static func e(_ msg: String) { write("E", msg) }

    private static func write(_ level: String, _ msg: String) {
        let ts = Int64(Date().timeIntervalSince1970 * 1000)
        let line = "\(ts)|\(level)|\(msg.replacingOccurrences(of: "\n", with: recordSep))\n"
        queue.async {
            let fm = FileManager.default
            if !fm.fileExists(atPath: fileURL.path) {
                fm.createFile(atPath: fileURL.path, contents: nil)
            }
            if let attrs = try? fm.attributesOfItem(atPath: fileURL.path),
               let size = attrs[.size] as? Int, size > maxBytes,
               let text = try? String(contentsOf: fileURL, encoding: .utf8) {
                let kept = text.split(separator: "\n", omittingEmptySubsequences: true).suffix(keepLines)
                try? (kept.joined(separator: "\n") + "\n").write(to: fileURL, atomically: true, encoding: .utf8)
            }
            guard let data = line.data(using: .utf8),
                  let handle = try? FileHandle(forWritingTo: fileURL) else { return }
            defer { try? handle.close() }
            _ = try? handle.seekToEnd()
            try? handle.write(contentsOf: data)
        }
    }

    public static func read() -> [LogEntry] {
        queue.sync {
            guard let text = try? String(contentsOf: fileURL, encoding: .utf8) else { return [] }
            return text.split(separator: "\n", omittingEmptySubsequences: true).suffix(600).compactMap { raw in
                let parts = raw.split(separator: "|", maxSplits: 2, omittingEmptySubsequences: false)
                guard parts.count == 3, let ts = Int64(parts[0]) else { return nil }
                return LogEntry(ts: ts, level: String(parts[1]), msg: parts[2].replacingOccurrences(of: recordSep, with: "\n"))
            }
        }
    }

    public static func clear() {
        queue.sync { _ = try? FileManager.default.removeItem(at: fileURL) }
    }

    public static func asText() -> String {
        read().map { "\($0.timeString) [\($0.level)] \($0.msg)" }.joined(separator: "\n")
    }
}
