// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "YoungBoyVPNShared",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [
        .library(name: "YoungBoyVPNShared", targets: ["YoungBoyVPNShared"])
    ],
    dependencies: [
        .package(url: "https://github.com/apple/swift-nio.git", from: "2.70.0"),
        .package(url: "https://github.com/apple/swift-nio-ssh.git", from: "0.9.0")
    ],
    targets: [
        .target(
            name: "YoungBoyVPNShared",
            dependencies: [
                .product(name: "NIOCore", package: "swift-nio"),
                .product(name: "NIOPosix", package: "swift-nio"),
                .product(name: "NIOSSH", package: "swift-nio-ssh")
            ],
            path: "Shared"
        )
    ]
)
