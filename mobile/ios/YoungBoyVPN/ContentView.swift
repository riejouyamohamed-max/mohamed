import NetworkExtension
import SwiftUI

struct ContentView: View {
    @ObservedObject var manager: VpnManager
    @State private var showImportSheet = false
    @State private var importInput = ""
    @State private var showCustomSheet = false
    @State private var editingProfile: VpnProfileConfig?

    var body: some View {
        TabView {
            DashboardTab(
                manager: manager,
                showImportSheet: $showImportSheet,
                onOpenCustom: { profile in
                    editingProfile = profile
                    showCustomSheet = true
                }
            )
            .tabItem {
                Label("VPN", systemImage: "shield.lefthalf.filled")
            }

            ServersTab(
                manager: manager,
                onOpenCustom: {
                    editingProfile = nil
                    showCustomSheet = true
                }
            )
            .tabItem {
                Label("Serveurs", systemImage: "server.rack")
            }

            SettingsTab(
                manager: manager,
                showImportSheet: $showImportSheet,
                onOpenCustom: {
                    editingProfile = nil
                    showCustomSheet = true
                }
            )
            .tabItem {
                Label("Paramètres", systemImage: "gearshape.fill")
            }
        }
        .preferredColorScheme(.dark)
        .sheet(isPresented: $showImportSheet) {
            NavigationStack {
                Form {
                    Section("Code Online / Offline, UDP Custom (udpcustom://, hysteria2://) ou .npvs / .dark") {
                        TextEditor(text: $importInput)
                            .frame(minHeight: 140)
                            .font(.system(.caption, design: .monospaced))
                    }
                }
                .navigationTitle("Importer Configuration")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Fermer") { showImportSheet = false }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Importer") {
                            let text = importInput
                            importInput = ""
                            showImportSheet = false
                            Task { await manager.importConfig(text) }
                        }
                        .disabled(importInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
            }
        }
        .sheet(isPresented: $showCustomSheet) {
            CustomServerSheet(
                manager: manager,
                existing: editingProfile,
                onDismiss: { showCustomSheet = false }
            )
        }
    }
}

private struct DashboardTab: View {
    @ObservedObject var manager: VpnManager
    @Binding var showImportSheet: Bool
    var onOpenCustom: (VpnProfileConfig?) -> Void

    private var statusColor: Color {
        switch manager.vpnStatus {
        case .connected: return .green
        case .connecting, .reasserting: return .orange
        default: return .cyan
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    if let banner = manager.bannerMessage {
                        Text(banner)
                            .font(.footnote)
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(manager.isErrorBanner ? Color.red.opacity(0.25) : Color.cyan.opacity(0.2))
                            .cornerRadius(10)
                    }

                    Button {
                        manager.toggleConnection()
                    } label: {
                        VStack(spacing: 8) {
                            Image(systemName: "power")
                                .font(.system(size: 40, weight: .bold))
                            Text(manager.vpnStatus == .connected ? "DISCONNECT" : "CONNECT")
                                .font(.headline)
                        }
                        .foregroundColor(statusColor)
                        .frame(width: 150, height: 150)
                        .background(Color(red: 0.08, green: 0.12, blue: 0.22))
                        .clipShape(Circle())
                        .overlay(Circle().stroke(statusColor, lineWidth: 4))
                    }
                    .padding(.top, 8)

                    VStack(spacing: 4) {
                        Text(manager.metrics.statusText)
                            .font(.headline)
                            .foregroundColor(statusColor)
                        Text("Serveur : \(manager.metrics.serverName) (\(manager.metrics.sshHost)) · \(manager.metrics.protocolMode.uppercased())")
                            .font(.subheadline)
                            .foregroundColor(.secondary)
                    }

                    HStack(spacing: 10) {
                        MetricTile(title: "Ping", value: manager.metrics.pingMs > 0 ? "\(Int(manager.metrics.pingMs)) ms" : "—")
                        MetricTile(title: "Download", value: String(format: "%.2f Mbps", manager.metrics.downloadMbps))
                        MetricTile(title: "Upload", value: String(format: "%.2f Mbps", manager.metrics.uploadMbps))
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text("Serveurs & Profils (\(manager.profiles.count))")
                                .font(.headline)
                            Spacer()
                            Button("Custom") { onOpenCustom(nil) }
                                .buttonStyle(.bordered)
                            Button("Importer") { showImportSheet = true }
                                .buttonStyle(.borderedProminent)
                        }
                        ForEach(manager.profiles) { p in
                            let selected = p.id == manager.settings.activeProfileId
                            HStack(spacing: 8) {
                                VStack(alignment: .leading, spacing: 3) {
                                    let modeTag = p.protocolMode == "ssh_payload"
                                        ? "SSH:\(p.port)"
                                        : "\(p.protocolMode.uppercased()) UDP:\(p.udpConfig.udpPort)"
                                    Text(p.label).font(.subheadline.bold())
                                    Text("\(p.sshuser)@\(p.sshhost) · [\(modeTag)]")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                }
                                Spacer()
                                if selected {
                                    Text("ACTIF").font(.caption.bold()).foregroundColor(.cyan)
                                }
                                Button {
                                    onOpenCustom(p)
                                } label: {
                                    Image(systemName: "slider.horizontal.3")
                                        .foregroundColor(.cyan)
                                        .padding(6)
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(12)
                            .background(selected ? Color.blue.opacity(0.22) : Color(red: 0.08, green: 0.12, blue: 0.22))
                            .cornerRadius(12)
                            .onTapGesture {
                                manager.updateSettings { $0.activeProfileId = p.id }
                            }
                        }
                    }
                }
                .padding()
            }
            .navigationTitle("YoungBoy VPN")
        }
    }
}

private struct CustomServerSheet: View {
    @ObservedObject var manager: VpnManager
    let existing: VpnProfileConfig?
    let onDismiss: () -> Void

    @State private var label: String = "Serveur UDP App"
    @State private var host: String = ""
    @State private var username: String = ""
    @State private var password: String = ""
    @State private var protocolMode: String = "udp_custom"
    @State private var sshPort: String = "80"
    @State private var udpPort: String = "41234"
    @State private var portHopping: String = "41234-41300"
    @State private var intervalSec: String = "5"
    @State private var bufferKb: String = "512"
    @State private var mtu: String = "1360"
    @State private var upMbps: String = "50"
    @State private var downMbps: String = "150"
    @State private var obfsEnabled: Bool = false
    @State private var obfsPassword: String = ""
    @State private var dnsUdpForward: Bool = true
    @State private var didInit = false

    private var appDefaultHost: String {
        URL(string: manager.settings.apiBaseUrl)?.host ?? ""
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Identifiants UDP de l'App") {
                    Button("Générer User / Mot de passe UDP") {
                        let suffix = String(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(6)).lowercased()
                        username = "yb-udp-\(suffix)"
                        password = String(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(12))
                        if host.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !appDefaultHost.isEmpty {
                            host = appDefaultHost
                        }
                    }
                    if !appDefaultHost.isEmpty {
                        Button("Utiliser l'adresse de mon App (\(appDefaultHost))") {
                            host = appDefaultHost
                            udpPort = "41234"
                            portHopping = "41234-41300"
                        }
                    }
                }

                Section("Adresse & Identifiants") {
                    Picker("Mode de tunnel (séparé)", selection: $protocolMode) {
                        Text("UDP App (Custom)").tag("udp_custom")
                        Text("SSH Payload seul").tag("ssh_payload")
                        if existing?.protocolMode == "ssh_udp" {
                            Text("SSH + UDP (Hérité)").tag("ssh_udp")
                        }
                    }
                    TextField("Nom du serveur (ex: Serveur UDP App)", text: $label)
                    TextField("Adresse serveur (IP ou domaine)", text: $host)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField("Nom d'utilisateur UDP / SSH", text: $username)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField("Mot de passe UDP / SSH", text: $password)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }

                Section("Paramètres UDP & Réseau") {
                    HStack {
                        Text("Port UDP")
                        Spacer()
                        TextField("41234", text: $udpPort)
                            .keyboardType(.numberPad)
                            .multilineTextAlignment(.trailing)
                            .frame(width: 90)
                    }
                    HStack {
                        Text("Port SSH")
                        Spacer()
                        TextField("80", text: $sshPort)
                            .keyboardType(.numberPad)
                            .multilineTextAlignment(.trailing)
                            .frame(width: 90)
                    }
                    TextField("Port-Hopping (ex: 41234-41300)", text: $portHopping)
                        .textInputAutocapitalization(.never)
                    HStack {
                        Text("Intervalle keepalive (s)")
                        Spacer()
                        TextField("5", text: $intervalSec)
                            .keyboardType(.numberPad)
                            .multilineTextAlignment(.trailing)
                            .frame(width: 80)
                    }
                    HStack {
                        Text("Buffer UDP (Ko)")
                        Spacer()
                        TextField("512", text: $bufferKb)
                            .keyboardType(.numberPad)
                            .multilineTextAlignment(.trailing)
                            .frame(width: 80)
                    }
                    HStack {
                        Text("MTU")
                        Spacer()
                        TextField("1360", text: $mtu)
                            .keyboardType(.numberPad)
                            .multilineTextAlignment(.trailing)
                            .frame(width: 80)
                    }
                    HStack {
                        Text("Upload Mbps")
                        Spacer()
                        TextField("50", text: $upMbps)
                            .keyboardType(.numberPad)
                            .multilineTextAlignment(.trailing)
                            .frame(width: 80)
                    }
                    HStack {
                        Text("Download Mbps")
                        Spacer()
                        TextField("150", text: $downMbps)
                            .keyboardType(.numberPad)
                            .multilineTextAlignment(.trailing)
                            .frame(width: 80)
                    }
                    Toggle("Obfuscation Salamander / XOR", isOn: $obfsEnabled)
                    if obfsEnabled {
                        TextField("Clé obfuscation", text: $obfsPassword)
                            .textInputAutocapitalization(.never)
                    }
                    Toggle("Routage DNS via UDP", isOn: $dnsUdpForward)
                }
            }
            .navigationTitle(existing == nil ? "Serveur UDP App" : "Modifier Serveur")
            .onAppear {
                guard !didInit else { return }
                didInit = true
                if let s = existing {
                    label = s.label
                    host = s.sshhost
                    username = s.sshuser
                    password = s.sshpass
                    protocolMode = s.protocolMode
                    sshPort = "\(s.port)"
                    udpPort = "\(s.udpConfig.udpPort)"
                    portHopping = s.udpConfig.portHopping
                    intervalSec = "\(s.udpConfig.intervalSec)"
                    bufferKb = "\(s.udpConfig.bufferKb)"
                    mtu = "\(s.udpConfig.mtu)"
                    upMbps = "\(s.udpConfig.upMbps)"
                    downMbps = "\(s.udpConfig.downMbps)"
                    obfsEnabled = s.udpConfig.obfsType != "none" && !s.udpConfig.obfsPassword.isEmpty
                    obfsPassword = s.udpConfig.obfsPassword
                    dnsUdpForward = s.udpConfig.dnsUdpForward
                } else {
                    host = appDefaultHost
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Fermer") { onDismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Enregistrer") {
                        let cleanHost = host.trimmingCharacters(in: .whitespacesAndNewlines)
                        let cleanUser = username.trimmingCharacters(in: .whitespacesAndNewlines)
                        let cleanPass = password.trimmingCharacters(in: .whitespacesAndNewlines)
                        let udp = UdpTunnelConfig(
                            enabled: protocolMode != "ssh_payload",
                            protocolMode: protocolMode,
                            udpPort: max(1, min(65535, Int(udpPort) ?? 41234)),
                            portHopping: portHopping.trimmingCharacters(in: .whitespacesAndNewlines),
                            obfsType: obfsEnabled ? "salamander" : "none",
                            obfsPassword: obfsPassword.trimmingCharacters(in: .whitespacesAndNewlines),
                            intervalSec: max(1, min(60, Int(intervalSec) ?? 5)),
                            bufferKb: max(64, min(4096, Int(bufferKb) ?? 512)),
                            mtu: max(1200, min(1500, Int(mtu) ?? 1360)),
                            upMbps: max(1, Int(upMbps) ?? 50),
                            downMbps: max(1, Int(downMbps) ?? 150),
                            badVpnPort: 7300,
                            dnsUdpForward: dnsUdpForward
                        )
                        let newProfile = VpnProfileConfig(
                            id: existing?.id ?? "custom-\(Int64(Date().timeIntervalSince1970 * 1000))",
                            label: label.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Serveur UDP \(cleanHost)" : label.trimmingCharacters(in: .whitespacesAndNewlines),
                            sourceFormat: existing?.sourceFormat == "api" ? "custom-server" : (existing?.sourceFormat ?? "custom-server"),
                            protocolMode: protocolMode,
                            sshhost: cleanHost,
                            port: max(1, min(65535, Int(sshPort) ?? 80)),
                            sshuser: cleanUser,
                            sshpass: cleanPass,
                            front: existing?.front ?? cleanHost,
                            distribution: existing?.distribution ?? "d16l6nb4do0zu4.cloudfront.net",
                            backend: existing?.backend ?? "crashlyticsreports-pa.googleapis.com",
                            payload: protocolMode == "udp_custom" ? "" : (existing?.payload ?? ""),
                            fallbackHosts: [cleanHost] + (existing?.fallbackHosts ?? []).filter { $0 != cleanHost },
                            udpConfig: udp,
                            expiresAt: existing?.expiresAt ?? (Int64(Date().timeIntervalSince1970 * 1000) + 4 * 86_400_000)
                        )
                        onDismiss()
                        Task { await manager.saveCustomServerProfile(newProfile) }
                    }
                    .disabled(
                        host.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
                        username.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
                        password.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    )
                }
            }
        }
    }
}

private struct MetricTile: View {
    let title: String
    let value: String
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundColor(.secondary)
            Text(value).font(.subheadline.bold())
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(Color(red: 0.08, green: 0.12, blue: 0.22))
        .cornerRadius(12)
    }
}

private struct ServersTab: View {
    @ObservedObject var manager: VpnManager
    var onOpenCustom: () -> Void

    var body: some View {
        NavigationStack {
            List {
                Section("Smart Server & Performance") {
                    Toggle("Sélection intelligente (Auto)", isOn: Binding(
                        get: { manager.settings.smartSelection },
                        set: { v in manager.updateSettings { $0.smartSelection = v } }
                    ))
                    Toggle("Speed Boost TCP (Buffers & NoDelay)", isOn: Binding(
                        get: { manager.settings.speedBoostEnabled },
                        set: { v in manager.updateSettings { $0.speedBoostEnabled = v } }
                    ))
                }
                Section("Serveurs Danael (classés par débit réel)") {
                    ForEach(manager.servers) { s in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text("\(s.name) · \(s.city)").font(.headline)
                                Spacer()
                                Text(s.recommended ? "RECOMMANDÉ" : s.quality_label.uppercased())
                                    .font(.caption.bold())
                                    .foregroundColor(s.available ? .green : .red)
                            }
                            Text("Score \(String(format: "%.1f", s.speed_score)) · \(s.mbps.map { String(format: "%.1f Mbps", $0) } ?? "—") · Ping \(s.latency_ms.map { "\(Int($0)) ms" } ?? "—")")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                        .contentShape(Rectangle())
                        .onTapGesture {
                            manager.updateSettings {
                                $0.smartSelection = false
                                $0.selectedServerKey = s.key
                            }
                        }
                    }
                }
            }
            .navigationTitle("Serveurs")
            .toolbar {
                ToolbarItemGroup(placement: .primaryAction) {
                    Button("+ Custom") { onOpenCustom() }
                    Button("Tester") {
                        Task { await manager.refreshBackend(forceBenchmark: true) }
                    }
                }
            }
        }
    }
}

private struct SettingsTab: View {
    @ObservedObject var manager: VpnManager
    @Binding var showImportSheet: Bool
    var onOpenCustom: () -> Void
    @State private var urlInput = ""
    @State private var userInput = ""
    @State private var passInput = ""

    var body: some View {
        NavigationStack {
            Form {
                if manager.isLoggedIn, let u = manager.user {
                    Section("Compte connecté") {
                        Text("\(u.username) (\(u.role))")
                        Text("Quota : \(u.dailyUsed)/\(u.dailyLimit) · Validité : \(u.retentionDays) jours")
                            .font(.caption)
                            .foregroundColor(.secondary)
                        Button("Configurer Serveur Custom UDP") { onOpenCustom() }
                        Button("Importer Code / Fichier") { showImportSheet = true }
                        Button("Déconnexion", role: .destructive) { manager.logout() }
                    }
                } else {
                    Section("Connexion YoungBoy Engine") {
                        TextField("URL Serveur HTTPS", text: $urlInput)
                            .textInputAutocapitalization(.never)
                            .keyboardType(.URL)
                        TextField("Identifiant", text: $userInput)
                            .textInputAutocapitalization(.never)
                        SecureField("Mot de passe", text: $passInput)
                        Button("Se connecter") {
                            Task { await manager.login(url: urlInput, username: userInput, password: passInput) }
                        }
                        .disabled(urlInput.isEmpty || userInput.isEmpty || passInput.isEmpty || manager.loading)
                        Button("Configurer Serveur Custom UDP (hors ligne)") { onOpenCustom() }
                    }
                }

                Section("Tunnel & Réseau") {
                    Toggle("Reconnexion automatique", isOn: Binding(
                        get: { manager.settings.autoReconnect },
                        set: { v in manager.updateSettings { $0.autoReconnect = v } }
                    ))
                    Toggle("Notifications de statut", isOn: Binding(
                        get: { manager.settings.notificationsEnabled },
                        set: { v in manager.updateSettings { $0.notificationsEnabled = v } }
                    ))
                }
            }
            .navigationTitle("Paramètres")
            .onAppear {
                if urlInput.isEmpty { urlInput = manager.settings.apiBaseUrl }
            }
        }
    }
}
