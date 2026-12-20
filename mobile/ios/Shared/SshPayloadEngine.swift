import Foundation
import Darwin
import NIOCore
import NIOPosix
import NIOSSH

/// Auth delegate pour connexion SSH par username / password.
private final class PasswordAuthDelegate: NIOSSHClientUserAuthenticationDelegate {
    private let username: String
    private let password: String
    private var attempted = false

    init(username: String, password: String) {
        self.username = username
        self.password = password
    }

    func nextAuthenticationType(
        availableMethods: NIOSSHAvailableUserAuthenticationMethods,
        nextChallengePromise: EventLoopPromise<NIOSSHUserAuthenticationOffer?>
    ) {
        if !attempted && availableMethods.contains(.password) {
            attempted = true
            nextChallengePromise.succeed(
                NIOSSHUserAuthenticationOffer(
                    username: username,
                    serviceName: "",
                    offer: .password(.init(password: password))
                )
            )
        } else {
            nextChallengePromise.succeed(nil)
        }
    }
}

private final class AcceptAllHostKeysDelegate: NIOSSHClientServerAuthenticationDelegate {
    func validateHostKey(
        hostKey: NIOSSHPublicKey,
        validationCompletePromise: EventLoopPromise<Void>
    ) {
        validationCompletePromise.succeed(())
    }
}

/// Handler injectant le payload HTTP avant de laisser NIOSSHHandler prendre la main sur le canal TCP.
private final class HttpPayloadUpgradeHandler: ChannelInboundHandler, RemovableChannelHandler {
    typealias InboundIn = ByteBuffer
    typealias InboundOut = ByteBuffer
    typealias OutboundOut = ByteBuffer

    private let renderedPayload: String
    private let upgradePromise: EventLoopPromise<Void>
    private var buffer = Data()
    private var upgraded = false

    init(renderedPayload: String, upgradePromise: EventLoopPromise<Void>) {
        self.renderedPayload = renderedPayload
        self.upgradePromise = upgradePromise
    }

    func channelActive(context: ChannelHandlerContext) {
        let outText = renderedPayload.hasSuffix("\r\n\r\n") ? renderedPayload : "\(renderedPayload)\r\n\r\n"
        var outBuf = context.channel.allocator.buffer(capacity: outText.utf8.count)
        outBuf.writeString(outText)
        context.writeAndFlush(wrapOutboundOut(outBuf), promise: nil)
    }

    func channelRead(context: ChannelHandlerContext, data: NIOAny) {
        if upgraded {
            context.fireChannelRead(data)
            return
        }
        var buf = unwrapInboundIn(data)
        if let bytes = buf.readBytes(length: buf.readableBytes) {
            buffer.append(contentsOf: bytes)
        }

        let str = String(decoding: buffer, as: UTF8.self)
        if str.hasPrefix("SSH-") {
            completeUpgrade(context: context, leftover: buffer)
            return
        }
        if let range = str.range(of: "\r\n\r\n") {
            let head = String(str[..<range.lowerBound])
            let statusLine = head.components(separatedBy: "\r\n").first ?? ""
            guard statusLine.range(of: "^HTTP/1\\.[01]\\s+(101|200)\\b", options: [.regularExpression, .caseInsensitive]) != nil else {
                upgradePromise.fail(NSError(domain: "SshPayloadEngine", code: 400, userInfo: [
                    NSLocalizedDescriptionKey: "Payload refusé : \(statusLine)"
                ]))
                context.close(promise: nil)
                return
            }
            let sepEnd = str.distance(from: str.startIndex, to: range.upperBound)
            let leftover = Data(buffer.dropFirst(sepEnd))
            completeUpgrade(context: context, leftover: leftover)
        }
    }

    private func completeUpgrade(context: ChannelHandlerContext, leftover: Data) {
        upgraded = true
        upgradePromise.succeed(())
        let pipeline = context.pipeline
        _ = pipeline.removeHandler(self)
        if !leftover.isEmpty {
            var rem = context.channel.allocator.buffer(capacity: leftover.count)
            rem.writeBytes(leftover)
            context.fireChannelRead(wrapInboundOut(rem))
        }
    }

    func errorCaught(context: ChannelHandlerContext, error: Error) {
        if !upgraded {
            upgradePromise.fail(error)
        }
        context.close(promise: nil)
    }
}

/// Moteur SSH natif iOS basé sur SwiftNIO + SwiftNIOSSH.
public final class SshPayloadEngine {
    private let group = MultiThreadedEventLoopGroup(numberOfThreads: 2)
    private var rootChannel: Channel?
    private var sshHandler: NIOSSHHandler?

    public private(set) var rxBytes: UInt64 = 0
    public private(set) var txBytes: UInt64 = 0
    public private(set) var lastPingMs: Double = 0

    public init() {}

    public func connect(profile: VpnProfileConfig, overrideHost: String? = nil) async throws {
        await disconnect()
        let host = (overrideHost ?? profile.sshhost).trimmingCharacters(in: .whitespacesAndNewlines)
        let targetHost = host.isEmpty ? profile.sshhost : host
        let t0 = DispatchTime.now().uptimeNanoseconds

        let rendered = profile.payload
            .replacingOccurrences(of: "[host]", with: "\(targetHost):\(profile.port)")
            .replacingOccurrences(of: "[ua]", with: "YoungBoyVPN/2.0-iOS")
            .replacingOccurrences(of: "[crlf]", with: "\r\n")

        let bootstrap = ClientBootstrap(group: group)
            .channelOption(ChannelOptions.socketOption(.so_reuseaddr), value: 1)
            .channelOption(ChannelOptions.socket(SocketOptionLevel(IPPROTO_TCP), TCP_NODELAY), value: profile.boost.tcpNoDelay ? 1 : 0)
            .channelOption(ChannelOptions.socket(SocketOptionLevel(SOL_SOCKET), SO_RCVBUF), value: SocketOptionValue(profile.boost.recvBufferBytes))
            .channelOption(ChannelOptions.socket(SocketOptionLevel(SOL_SOCKET), SO_SNDBUF), value: SocketOptionValue(profile.boost.sendBufferBytes))
            .connectTimeout(.seconds(10))

        let ch = try await bootstrap.connect(host: targetHost, port: profile.port).get()
        self.rootChannel = ch

        if !rendered.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let upgradePromise = ch.eventLoop.makePromise(of: Void.self)
            try await ch.pipeline.addHandler(HttpPayloadUpgradeHandler(renderedPayload: rendered, upgradePromise: upgradePromise)).get()
            try await upgradePromise.futureResult.get()
        }

        let handler = NIOSSHHandler(
            role: .client(
                .init(
                    userAuthDelegate: PasswordAuthDelegate(username: profile.sshuser, password: profile.sshpass),
                    serverAuthDelegate: AcceptAllHostKeysDelegate()
                )
            ),
            allocator: ch.allocator,
            inboundChildChannelInitializer: nil
        )
        try await ch.pipeline.addHandler(handler).get()
        self.sshHandler = handler

        let dt = Double(DispatchTime.now().uptimeNanoseconds - t0) / 1_000_000.0
        self.lastPingMs = max(1, (dt * 100).rounded() / 100)
    }

    public func openDirectTcpChannel(targetHost: String, targetPort: Int) async throws -> Channel {
        guard let ch = rootChannel, let ssh = sshHandler, ch.isActive else {
            throw NSError(domain: "SshPayloadEngine", code: 503, userInfo: [
                NSLocalizedDescriptionKey: "Tunnel SSH non connecté"
            ])
        }
        let childPromise = ch.eventLoop.makePromise(of: Channel.self)
        let origAddr = try SocketAddress(ipAddress: "127.0.0.1", port: 0)
        ch.eventLoop.execute {
            ssh.createChannel(childPromise, channelType: .directTCPIP(.init(targetHost: targetHost, targetPort: targetPort, originatorAddress: origAddr))) { childChannel, _ in
                childChannel.eventLoop.makeSucceededVoidFuture()
            }
        }
        return try await childPromise.futureResult.get()
    }

    public func addRx(_ count: Int) {
        if count > 0 { rxBytes &+= UInt64(count) }
    }

    public func addTx(_ count: Int) {
        if count > 0 { txBytes &+= UInt64(count) }
    }

    public func disconnect() async {
        if let ch = rootChannel {
            try? await ch.close().get()
        }
        rootChannel = nil
        sshHandler = nil
    }

    deinit {
        try? group.syncShutdownGracefully()
    }
}
