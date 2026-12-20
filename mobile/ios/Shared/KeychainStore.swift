import Foundation
import Security

public final class KeychainStore {
    public static let shared = KeychainStore()
    public static let appGroupId = "group.com.youngboy.vpn"
    private let service = "com.youngboy.vpn.keychain"

    private let sharedDefaults: UserDefaults? = UserDefaults(suiteName: KeychainStore.appGroupId)

    private init() {}

    public func saveSecret(_ value: String, account: String) {
        guard let data = value.data(using: .utf8) else { return }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        SecItemDelete(query as CFDictionary)
        var attrs = query
        attrs[kSecValueData as String] = data
        attrs[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(attrs as CFDictionary, nil)
    }

    public func readSecret(account: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    public func deleteSecret(account: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        SecItemDelete(query as CFDictionary)
    }

    public func saveProfiles(_ profiles: [VpnProfileConfig]) {
        guard let data = try? JSONEncoder().encode(profiles),
              let str = String(data: data, encoding: .utf8) else { return }
        saveSecret(str, account: "ybvpn_profiles")
    }

    public func loadProfiles() -> [VpnProfileConfig] {
        guard let str = readSecret(account: "ybvpn_profiles"),
              let data = str.data(using: .utf8),
              let decoded = try? JSONDecoder().decode([VpnProfileConfig].self, from: data) else {
            return []
        }
        return decoded.filter { !$0.isExpired() }
    }

    public func saveSettings(_ settings: AppSettings) {
        if let data = try? JSONEncoder().encode(settings) {
            sharedDefaults?.set(data, forKey: "ybvpn_settings")
        }
    }

    public func loadSettings() -> AppSettings {
        guard let data = sharedDefaults?.data(forKey: "ybvpn_settings"),
              let decoded = try? JSONDecoder().decode(AppSettings.self, from: data) else {
            return AppSettings()
        }
        return decoded
    }

    public func saveLiveMetrics(_ metrics: TunnelMetrics) {
        if let data = try? JSONEncoder().encode(metrics) {
            sharedDefaults?.set(data, forKey: "ybvpn_live_metrics")
        }
    }

    public func loadLiveMetrics() -> TunnelMetrics {
        guard let data = sharedDefaults?.data(forKey: "ybvpn_live_metrics"),
              let decoded = try? JSONDecoder().decode(TunnelMetrics.self, from: data) else {
            return .idle
        }
        return decoded
    }
}
