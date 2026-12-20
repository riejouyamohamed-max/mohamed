import Foundation
import Network
import NetworkExtension
import NIOCore

final class PacketTunnelProvider: NEPacketTunnelProvider {

    private var sshEngine: SshPayloadEngine?
    private var udpEngine: UdpCustomEngine?
    private var pathMonitor: NWPathMonitor?
    private var activeProfile: VpnProfileConfig?
    private var isRunning = false
    private var connectedAtMs: Int64 = 0
    private var failoverCount: Int = 0
    private var serverName: String = "Danael Auto"
    private var activeHost: String = "m.batch.com"
    private var statsTimer: DispatchSourceTimer?
    private var prevRx: UInt64 = 0
    private var prevTx: UInt64 = 0
    private var reconnecting = false

    override func startTunnel(options: [String: NSObject]?, completionHandler: @escaping (Error?) -> Void) {
        let profileData = (options?["profileJson"] as? String)?.data(using: .utf8)
            ?? (protocolConfiguration as? NETunnelProviderProtocol)?.providerConfiguration?["profileJson"] as? Data

        guard let data = profileData,
              let profile = try? JSONDecoder().decode(VpnProfileConfig.self, from: data) else {
            completionHandler(NSError(domain: "YoungBoyVPN", code: 400, userInfo: [
                NSLocalizedDescriptionKey: "Configuration VPN introuvable."
            ]))
            return
        }

        if profile.isExpired() {
            completionHandler(NSError(domain: "YoungBoyVPN", code: 403, userInfo: [
                NSLocalizedDescriptionKey: "Configuration expirée (validité 4 jours)."
            ]))
            return
        }

        self.activeProfile = profile
        self.serverName = (options?["serverName"] as? String) ?? profile.label
        self.activeHost = profile.sshhost
        self.isRunning = true

        Task {
            do {
                let mode = profile.protocolMode.isEmpty ? "ssh_payload" : profile.protocolMode
                let pureUdp = (mode == "udp_custom" || mode == "hysteria2" || mode == "hysteria1")
                let wantsSsh = !pureUdp
                let wantsUdp = pureUdp || (mode == "ssh_udp" && profile.udpConfig.enabled)

                if wantsSsh {
                    let sEngine = SshPayloadEngine()
                    self.sshEngine = sEngine
                    try await sEngine.connect(profile: profile, overrideHost: self.activeHost)
                }

                if wantsUdp {
                    let uEngine = UdpCustomEngine()
                    self.udpEngine = uEngine
                    if pureUdp {
                        try await uEngine.connect(profile: profile, overrideHost: self.activeHost)
                    } else {
                        Task {
                            try? await uEngine.connect(profile: profile, overrideHost: self.activeHost)
                        }
                    }
                }

                let mtu = wantsUdp ? max(1280, min(1500, profile.udpConfig.mtu)) : 1500
                let settings = self.buildTunnelNetworkSettings(tunnelRemoteAddress: self.activeHost, mtu: mtu)
                try await setTunnelNetworkSettings(settings)

                self.connectedAtMs = Int64(Date().timeIntervalSince1970 * 1000)
                self.startStatsPublisher()
                self.startPathMonitor()
                self.startPacketReadLoop()
                completionHandler(nil)
            } catch {
                self.isRunning = false
                KeychainStore.shared.saveLiveMetrics(.idle)
                completionHandler(error)
            }
        }
    }

    override func stopTunnel(with reason: NEProviderStopReason, completionHandler: @escaping () -> Void) {
        isRunning = false
        statsTimer?.cancel()
        statsTimer = nil
        pathMonitor?.cancel()
        pathMonitor = nil
        KeychainStore.shared.saveLiveMetrics(.idle)

        Task {
            await sshEngine?.disconnect()
            sshEngine = nil
            udpEngine?.disconnect()
            udpEngine = nil
            completionHandler()
        }
    }

    override func handleAppMessage(_ messageData: Data, completionHandler: ((Data?) -> Void)?) {
        let metrics = KeychainStore.shared.loadLiveMetrics()
        let encoded = try? JSONEncoder().encode(metrics)
        completionHandler?(encoded)
    }

    private func buildTunnelNetworkSettings(tunnelRemoteAddress: String, mtu: Int) -> NEPacketTunnelNetworkSettings {
        let settings = NEPacketTunnelNetworkSettings(tunnelRemoteAddress: tunnelRemoteAddress)
        settings.mtu = NSNumber(value: mtu)

        let ipv4 = NEIPv4Settings(addresses: ["10.88.0.2"], subnetMasks: ["255.255.255.0"])
        ipv4.includedRoutes = [NEIPv4Route.default()]
        settings.ipv4Settings = ipv4

        let dns = NEDNSSettings(servers: ["1.1.1.1", "8.8.8.8"])
        dns.matchDomains = [""]
        settings.dnsSettings = dns
        return settings
    }

    private func startPacketReadLoop() {
        packetFlow.readPackets { [weak self] packets, protocols in
            guard let self = self, self.isRunning else { return }
            for (index, packet) in packets.enumerated() where index < protocols.count {
                if packet.count >= 28 {
                    let version = (packet[0] >> 4) & 0x0F
                    let ihl = Int(packet[0] & 0x0F) * 4
                    let proto = packet[9]
                    if version == 4 && proto == 17 && packet.count >= ihl + 8 {
                        let dstPort = (UInt16(packet[ihl + 2]) << 8) | UInt16(packet[ihl + 3])
                        if dstPort == 53 {
                            self.forwardDnsPacket(reqPacket: packet, ihl: ihl)
                        }
                    }
                }
            }
            self.startPacketReadLoop()
        }
    }

    private func forwardDnsPacket(reqPacket: Data, ihl: Int) {
        let udpOffset = ihl
        let dnsQuery = reqPacket.subdata(in: (udpOffset + 8)..<reqPacket.count)
        guard dnsQuery.count >= 12 else { return }

        let mode = activeProfile?.protocolMode ?? "ssh_payload"
        let preferUdp = (mode != "ssh_payload") && (activeProfile?.udpConfig.dnsUdpForward ?? true) && udpEngine != nil
        if preferUdp, let uEngine = udpEngine {
            Task { [weak self] in
                guard let self = self else { return }
                if let dnsResponse = await uEngine.forwardDnsDatagram(dnsQuery) {
                    let srcIp = reqPacket.subdata(in: 16..<20)
                    let dstIp = reqPacket.subdata(in: 12..<16)
                    let dstPort = (UInt16(reqPacket[udpOffset]) << 8) | UInt16(reqPacket[udpOffset + 1])
                    let reply = self.buildIpv4UdpPacket(srcIp: srcIp, dstIp: dstIp, srcPort: 53, dstPort: dstPort, payload: dnsResponse)
                    self.packetFlow.writePackets([reply], withProtocols: [NSNumber(value: AF_INET)])
                } else if self.sshEngine != nil {
                    self.forwardDnsOverSsh(reqPacket: reqPacket, ihl: ihl, dnsQuery: dnsQuery)
                }
            }
            return
        }

        forwardDnsOverSsh(reqPacket: reqPacket, ihl: ihl, dnsQuery: dnsQuery)
    }

    private func forwardDnsOverSsh(reqPacket: Data, ihl: Int, dnsQuery: Data) {
        guard let engine = sshEngine else { return }
        let udpOffset = ihl

        Task {
            do {
                let channel = try await engine.openDirectTcpChannel(targetHost: "1.1.1.1", targetPort: 53)
                var framed = channel.allocator.buffer(capacity: 2 + dnsQuery.count)
                framed.writeInteger(UInt16(dnsQuery.count), endianness: .big)
                framed.writeBytes(dnsQuery)
                engine.addTx(dnsQuery.count)

                let collector = DnsTcpCollectorHandler { [weak self] dnsResponse in
                    guard let self = self, !dnsResponse.isEmpty else { return }
                    engine.addRx(dnsResponse.count)
                    let srcIp = reqPacket.subdata(in: 16..<20)
                    let dstIp = reqPacket.subdata(in: 12..<16)
                    let dstPort = (UInt16(reqPacket[udpOffset]) << 8) | UInt16(reqPacket[udpOffset + 1])
                    let reply = self.buildIpv4UdpPacket(srcIp: srcIp, dstIp: dstIp, srcPort: 53, dstPort: dstPort, payload: dnsResponse)
                    self.packetFlow.writePackets([reply], withProtocols: [NSNumber(value: AF_INET)])
                }
                try await channel.pipeline.addHandler(collector).get()
                try await channel.writeAndFlush(framed).get()
            } catch {
                // DNS fallback ignored cleanly on transient socket drop
            }
        }
    }

    private func startPathMonitor() {
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak self] path in
            guard let self = self, self.isRunning, let profile = self.activeProfile else { return }
            if path.status != .satisfied {
                self.reconnecting = true
                Task { await self.attemptFailoverReconnect(profile: profile) }
            }
        }
        monitor.start(queue: DispatchQueue.global(qos: .utility))
        pathMonitor = monitor
    }

    private func attemptFailoverReconnect(profile: VpnProfileConfig) async {
        guard isRunning else { return }
        reconnecting = true
        failoverCount += 1
        let nextHost = await SmartServerSelector.pickFailoverHost(primary: activeHost, fallbacks: profile.fallbackHosts)
        activeHost = nextHost
        let mode = profile.protocolMode.isEmpty ? "ssh_payload" : profile.protocolMode
        let pureUdp = (mode == "udp_custom" || mode == "hysteria2" || mode == "hysteria1")
        let wantsUdp = pureUdp || (mode == "ssh_udp" && profile.udpConfig.enabled)
        do {
            if !pureUdp {
                try await sshEngine?.connect(profile: profile, overrideHost: nextHost)
            }
            if wantsUdp {
                try await udpEngine?.connect(profile: profile, overrideHost: nextHost)
            }
            let mtu = wantsUdp ? max(1280, min(1500, profile.udpConfig.mtu)) : 1500
            let settings = buildTunnelNetworkSettings(tunnelRemoteAddress: nextHost, mtu: mtu)
            try await setTunnelNetworkSettings(settings)
            reconnecting = false
        } catch {
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            reconnecting = false
        }
    }

    private func startStatsPublisher() {
        let timer = DispatchSource.makeTimerSource(queue: DispatchQueue.global(qos: .utility))
        timer.schedule(deadline: .now() + 1, repeating: 1.0)
        timer.setEventHandler { [weak self] in
            guard let self = self else { return }
            let rx = (self.sshEngine?.rxBytes ?? 0) &+ (self.udpEngine?.rxBytes ?? 0)
            let tx = (self.sshEngine?.txBytes ?? 0) &+ (self.udpEngine?.txBytes ?? 0)
            let dlMbps = Double(rx >= self.prevRx ? rx - self.prevRx : 0) * 8.0 / 1_000_000.0
            let ulMbps = Double(tx >= self.prevTx ? tx - self.prevTx : 0) * 8.0 / 1_000_000.0
            self.prevRx = rx
            self.prevTx = tx

            let mode = self.activeProfile?.protocolMode ?? "ssh_payload"
            let statusLabel: String = {
                if self.reconnecting { return "Reconnexion automatique..." }
                switch mode {
                case "udp_custom", "hysteria2", "hysteria1": return "Tunnel UDP Custom actif"
                case "ssh_udp": return (self.udpEngine?.connected == true) ? "Tunnel SSH + UDP actif" : "Tunnel SSH actif (UDP prêt)"
                default: return "Tunnel SSH actif"
                }
            }()
            let ping = (self.sshEngine?.lastPingMs ?? 0) > 0 ? (self.sshEngine?.lastPingMs ?? 0) : (self.udpEngine?.lastPingMs ?? 0)

            let metrics = TunnelMetrics(
                connected: self.isRunning && !self.reconnecting,
                statusText: statusLabel,
                serverName: self.serverName,
                sshHost: self.activeHost,
                protocolMode: mode,
                pingMs: ping,
                downloadMbps: (dlMbps * 100).rounded() / 100,
                uploadMbps: (ulMbps * 100).rounded() / 100,
                rxBytes: rx,
                txBytes: tx,
                connectedAtMs: self.connectedAtMs,
                failoverCount: self.failoverCount
            )
            KeychainStore.shared.saveLiveMetrics(metrics)
        }
        timer.resume()
        statsTimer = timer
    }

    private func buildIpv4UdpPacket(srcIp: Data, dstIp: Data, srcPort: UInt16, dstPort: UInt16, payload: Data) -> Data {
        let totalLen = 20 + 8 + payload.count
        var bytes = [UInt8](repeating: 0, count: totalLen)
        bytes[0] = 0x45
        bytes[2] = UInt8((totalLen >> 8) & 0xFF)
        bytes[3] = UInt8(totalLen & 0xFF)
        bytes[6] = 0x40
        bytes[8] = 64
        bytes[9] = 17
        bytes.replaceSubrange(12..<16, with: srcIp)
        bytes.replaceSubrange(16..<20, with: dstIp)

        var sum: UInt32 = 0
        for i in stride(from: 0, to: 20, by: 2) {
            sum += (UInt32(bytes[i]) << 8) | UInt32(bytes[i + 1])
        }
        while (sum >> 16) != 0 {
            sum = (sum & 0xFFFF) + (sum >> 16)
        }
        let csum = ~UInt16(sum & 0xFFFF)
        bytes[10] = UInt8((csum >> 8) & 0xFF)
        bytes[11] = UInt8(csum & 0xFF)

        let udpLen = UInt16(8 + payload.count)
        bytes[20] = UInt8((srcPort >> 8) & 0xFF)
        bytes[21] = UInt8(srcPort & 0xFF)
        bytes[22] = UInt8((dstPort >> 8) & 0xFF)
        bytes[23] = UInt8(dstPort & 0xFF)
        bytes[24] = UInt8((udpLen >> 8) & 0xFF)
        bytes[25] = UInt8(udpLen & 0xFF)
        bytes.replaceSubrange(28..<totalLen, with: payload)
        return Data(bytes)
    }
}

private final class DnsTcpCollectorHandler: ChannelInboundHandler {
    typealias InboundIn = ByteBuffer
    private var buf = Data()
    private let onResponse: (Data) -> Void
    private var delivered = false

    init(onResponse: @escaping (Data) -> Void) {
        self.onResponse = onResponse
    }

    func channelRead(context: ChannelHandlerContext, data: NIOAny) {
        var byteBuffer = unwrapInboundIn(data)
        if let chunk = byteBuffer.readBytes(length: byteBuffer.readableBytes) {
            buf.append(contentsOf: chunk)
        }
        guard !delivered, buf.count >= 2 else { return }
        let msgLen = (Int(buf[0]) << 8) | Int(buf[1])
        if buf.count >= 2 + msgLen {
            delivered = true
            let payload = buf.subdata(in: 2..<(2 + msgLen))
            onResponse(payload)
            context.close(promise: nil)
        }
    }
}
