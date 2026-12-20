import SwiftUI

@main
struct YoungBoyVPNApp: App {
    @StateObject private var vpnManager = VpnManager()

    var body: some Scene {
        WindowGroup {
            ContentView(manager: vpnManager)
                .onOpenURL { url in
                    let raw = url.absoluteString
                    if raw.hasPrefix("ybvpn://") || raw.hasPrefix("darktunnel://") {
                        Task { await vpnManager.importConfig(raw) }
                    }
                }
        }
    }
}
