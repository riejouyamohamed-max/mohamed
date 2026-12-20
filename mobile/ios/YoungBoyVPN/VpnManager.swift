import Foundation
import NetworkExtension
import SwiftUI

@MainActor
public final class VpnManager: ObservableObject {

    @Published public var settings: AppSettings
    @Published public var user: AuthUserInfo?
    @Published public var isLoggedIn: Bool = false
    @Published public var profiles: [VpnProfileConfig] = []
    @Published public var servers: [SmartServerNode] = []
    @Published public var metrics: TunnelMetrics = .idle
    @Published public var vpnStatus: NEVPNStatus = .disconnected
    @Published public var loading: Bool = false
    @Published public var bannerMessage: String?
    @Published public var isErrorBanner: Bool = false

    private var tunnelManager: NETunnelProviderManager?
    private var pollTimer: Timer?
    private let sessionId = UUID().uuidString

    private lazy var api = ApiClient(
        settingsProvider: { [weak self] in self?.settings ?? AppSettings() },
        tokenProvider: { KeychainStore.shared.readSecret(account: "ybvpn_token") }
    )

    public init() {
        self.settings = KeychainStore.shared.loadSettings()
        self.profiles = KeychainStore.shared.loadProfiles()
        if let userStr = KeychainStore.shared.readSecret(account: "ybvpn_user"),
           let data = userStr.data(using: .utf8),
           let decoded = try? JSONDecoder().decode(AuthUserInfo.self, from: data),
           let tok = KeychainStore.shared.readSecret(account: "ybvpn_token"), !tok.isEmpty {
            self.user = decoded
            self.isLoggedIn = true
        }
        loadOrCreateTunnelManager()
        startMetricsPolling()
        if isLoggedIn {
            Task { await refreshBackend(forceBenchmark: false) }
        }
    }

    public func updateSettings(_ block: (inout AppSettings) -> Void) {
        var copy = settings
        block(&copy)
        settings = copy
        KeychainStore.shared.saveSettings(copy)
    }

    public func login(url: String, username: String, password: String) async {
        loading = true
        bannerMessage = nil
        updateSettings { $0.apiBaseUrl = url }
        do {
            let (token, info) = try await api.login(username: username, password: password)
            KeychainStore.shared.saveSecret(token, account: "ybvpn_token")
            if let data = try? JSONEncoder().encode(info), let str = String(data: data, encoding: .utf8) {
                KeychainStore.shared.saveSecret(str, account: "ybvpn_user")
            }
            self.user = info
            self.isLoggedIn = true
            self.loading = false
            self.bannerMessage = "Connecté (\(info.username) · \(info.role))"
            self.isErrorBanner = false
            await refreshBackend(forceBenchmark: false)
        } catch {
            self.loading = false
            self.bannerMessage = error.localizedDescription
            self.isErrorBanner = true
        }
    }

    public func logout() {
        KeychainStore.shared.deleteSecret(account: "ybvpn_token")
        KeychainStore.shared.deleteSecret(account: "ybvpn_user")
        isLoggedIn = false
        user = nil
        bannerMessage = "Déconnecté. Vos profils offline restent enregistrés."
        isErrorBanner = false
    }

    public func refreshBackend(forceBenchmark: Bool = true) async {
        guard isLoggedIn else { return }
        loading = true
        do {
            async let srvTask = api.fetchServers(forceBenchmark: forceBenchmark)
            async let profTask = api.fetchProfiles()
            let (fetchedServers, apiProfiles) = try await (srvTask, profTask)
            let localOnly = KeychainStore.shared.loadProfiles().filter { $0.sourceFormat != "api" }
            var seenIds = Set<String>()
            var merged: [VpnProfileConfig] = []
            for p in localOnly + apiProfiles {
                if !seenIds.contains(p.id) {
                    seenIds.insert(p.id)
                    merged.append(p)
                }
            }
            KeychainStore.shared.saveProfiles(merged)
            self.servers = fetchedServers
            self.profiles = merged
            if settings.activeProfileId == nil, let first = merged.first {
                updateSettings { $0.activeProfileId = first.id }
            }
            self.loading = false
        } catch {
            self.loading = false
            self.bannerMessage = error.localizedDescription
            self.isErrorBanner = true
        }
    }

    public func saveCustomServerProfile(_ profile: VpnProfileConfig) async {
        var current = KeychainStore.shared.loadProfiles().filter { $0.id != profile.id }
        current.insert(profile, at: 0)
        KeychainStore.shared.saveProfiles(current)
        self.profiles = current
        updateSettings { $0.activeProfileId = profile.id }

        if isLoggedIn {
            do {
                try await api.saveCustomServer(profile)
                bannerMessage = "Serveur Custom enregistré & synchronisé (\(profile.sshhost):\(profile.udpConfig.udpPort))"
                isErrorBanner = false
                return
            } catch {
                bannerMessage = "Serveur Custom enregistré localement (sync cloud : \(error.localizedDescription))"
                isErrorBanner = false
                return
            }
        }
        bannerMessage = "Serveur Custom prêt (\(profile.protocolMode.uppercased()) · \(profile.sshhost):\(profile.udpConfig.udpPort))"
        isErrorBanner = false
    }

    public func importConfig(_ rawText: String) async {
        loading = true
        bannerMessage = nil
        do {
            let parsed = try ConfigImporter.parse(rawText)
            let profile: VpnProfileConfig
            switch parsed {
            case .ready(let p):
                profile = p
            case .onlineToken(let rawCode, let serverUrl, _):
                if !serverUrl.isEmpty && settings.apiBaseUrl.contains("example.com") {
                    updateSettings { $0.apiBaseUrl = serverUrl }
                }
                profile = try await api.resolveOnlineCode(rawCode)
            }
            var current = KeychainStore.shared.loadProfiles().filter { $0.id != profile.id }
            current.insert(profile, at: 0)
            KeychainStore.shared.saveProfiles(current)
            self.profiles = current
            updateSettings { $0.activeProfileId = profile.id }
            self.loading = false
            self.bannerMessage = "Importé (\(profile.sourceFormat)) : \(profile.label)"
            self.isErrorBanner = false
        } catch {
            self.loading = false
            self.bannerMessage = error.localizedDescription
            self.isErrorBanner = true
        }
    }

    public func toggleConnection() {
        if vpnStatus == .connected || vpnStatus == .connecting || vpnStatus == .reasserting {
            tunnelManager?.connection.stopVPNTunnel()
            return
        }
        guard let active = profiles.first(where: { $0.id == settings.activeProfileId }) ?? profiles.first else {
            bannerMessage = "Importez une configuration (.npvs, .dark, code) ou créez un Serveur Custom d'abord."
            isErrorBanner = true
            return
        }
        var tuned = active
        tuned.boost.enabled = settings.speedBoostEnabled
        let chosenServer = (settings.smartSelection || settings.selectedServerKey == "auto")
            ? (servers.first(where: { $0.recommended && $0.available }) ?? servers.first(where: { $0.available }))
            : servers.first(where: { $0.key == settings.selectedServerKey })
        let serverName = chosenServer.map { "\($0.name) (\($0.city))" } ?? tuned.label

        guard let encoded = try? JSONEncoder().encode(tuned),
              let jsonStr = String(data: encoded, encoding: .utf8) else { return }

        loadOrCreateTunnelManager { [weak self] manager in
            guard let self = self, let mgr = manager else { return }
            let proto = (mgr.protocolConfiguration as? NETunnelProviderProtocol) ?? NETunnelProviderProtocol()
            proto.providerBundleIdentifier = "com.youngboy.vpn.PacketTunnelExtension"
            proto.serverAddress = tuned.sshhost
            proto.providerConfiguration = ["profileJson": encoded]
            mgr.protocolConfiguration = proto
            mgr.localizedDescription = "YoungBoy VPN"
            mgr.isEnabled = true
            mgr.isOnDemandEnabled = self.settings.autoReconnect
            mgr.saveToPreferences { err in
                if let err = err {
                    Task { @MainActor in
                        self.bannerMessage = "Permission VPN requise : \(err.localizedDescription)"
                        self.isErrorBanner = true
                    }
                    return
                }
                mgr.loadFromPreferences { _ in
                    try? mgr.connection.startVPNTunnel(options: [
                        "profileJson": jsonStr as NSString,
                        "serverName": serverName as NSString
                    ])
                }
            }
        }
    }

    private func loadOrCreateTunnelManager(completion: ((NETunnelProviderManager?) -> Void)? = nil) {
        NETunnelProviderManager.loadAllFromPreferences { [weak self] managers, _ in
            let mgr = managers?.first ?? NETunnelProviderManager()
            Task { @MainActor in
                self?.tunnelManager = mgr
                self?.vpnStatus = mgr.connection.status
                completion?(mgr)
            }
        }
    }

    private func startMetricsPolling() {
        pollTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self = self else { return }
                if let status = self.tunnelManager?.connection.status {
                    self.vpnStatus = status
                }
                self.metrics = KeychainStore.shared.loadLiveMetrics()
                if self.vpnStatus == .connected, Int(Date().timeIntervalSince1970) % 15 == 0 {
                    let activeUser = self.profiles.first(where: { $0.id == self.settings.activeProfileId })?.sshuser
                    await self.api.sendTelemetry(
                        sessionId: self.sessionId,
                        serverName: self.metrics.serverName,
                        sshUsername: activeUser,
                        metrics: self.metrics,
                        boostEnabled: self.settings.speedBoostEnabled
                    )
                }
            }
        }
    }
}
