// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BennettVoice",
    platforms: [.iOS(.v16)],
    products: [.library(name: "BennettVoice", targets: ["BennettVoice"])],
    dependencies: [.package(name: "capacitor-ios", path: "../ios/App/CapApp-SPM/symlinks/capacitor-ios")],
    targets: [
        .target(
            name: "BennettVoice",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/BennettVoice")
    ]
)
