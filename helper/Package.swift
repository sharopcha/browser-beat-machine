// swift-tools-version: 5.10
import PackageDescription

let package = Package(
    name: "PushHelper",
    platforms: [
        // macOS 14 (Sonoma) — uses OMS 3.0.3 (Combine publisher API).
        // Upgrade to .v15 + OMS 4.x when on macOS 15+.
        .macOS(.v14)
    ],
    dependencies: [
        .package(url: "https://github.com/Kyome22/OpenMultitouchSupport.git", exact: "3.0.3")
    ],
    targets: [
        .executableTarget(
            name: "PushHelper",
            dependencies: [
                .product(name: "OpenMultitouchSupport", package: "OpenMultitouchSupport")
            ]
        )
    ]
)
