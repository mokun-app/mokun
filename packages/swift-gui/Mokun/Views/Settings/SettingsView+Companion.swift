import SwiftUI
import AppKit
import CoreImage.CIFilterBuiltins
import UniformTypeIdentifiers

extension SettingsView {
    // MARK: - iOS Companion

    @ViewBuilder
    var companionSection: some View {
        settingsSection(String(localized: "iOS Companion")) {
            Toggle(SettingsRowLabel.allowCompanion.title, isOn: $companionEnabled)
                .onChange(of: companionEnabled) { _, enabled in
                    Task { @MainActor in
                        if enabled {
                            await runtimeManager.startCompanion(port: companionPort)
                        } else {
                            runtimeManager.stopCompanion()
                        }
                    }
                }

            if companionEnabled {
                SettingsToggleRow(
                    title: String(localized: "Allow connections from other devices"),
                    detail: companionAllowNetwork
                        ? String(localized: "The companion listens on all interfaces. Keep the port reachable only on your trusted network — never port-forward it to the internet. Model & API keys stay on this Mac.")
                        : String(localized: "The companion only accepts connections from this Mac. Allow connections from other devices to pair your iPhone."),
                    isOn: $companionAllowNetwork
                )
                .onChange(of: companionAllowNetwork) { _, _ in
                    Task { @MainActor in
                        await runtimeManager.restartCompanion(port: companionPort)
                    }
                }

                SettingsToggleRow(
                    title: String(localized: "Allow code chats from the iPhone"),
                    detail: String(localized: "Your iPhone can open, continue and start code chats in your repositories. When it asks, Mokun starts that project on this Mac."),
                    isOn: Binding(
                        get: { runtimeManager.companionAllowCodeChats },
                        set: { allow in
                            Task { @MainActor in await runtimeManager.setCompanionAllowCodeChats(allow) }
                        }
                    ),
                    isEnabled: runtimeManager.companionRunning
                )

                HStack(spacing: 10) {
                    Circle()
                        .fill(runtimeManager.companionRunning ? MokunTheme.success : MokunTheme.warning)
                        .frame(width: 8, height: 8)
                        .accessibilityHidden(true)
                    SettingsRowText(title: companionRunningStatusText)
                    Spacer(minLength: 16)
                    if !runtimeManager.companionDevices.isEmpty {
                        Button("Revoke all devices") {
                            Task { @MainActor in
                                await runtimeManager.revokeAllCompanionDevices()
                            }
                        }
                        .buttonStyle(MokunSecondaryButtonStyle())
                        .help("Every paired phone is disconnected and must pair again.")
                    }
                }
                .frame(minHeight: MokunControlSize.row)

                if let err = runtimeManager.companionError {
                    Label(err, systemImage: "exclamationmark.triangle.fill")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.danger)
                        .labelStyle(.titleAndIcon)
                        .settingsCardRole(.note)
                }

                if !runtimeManager.companionRunning {
                    SettingsRow(title: SettingsRowLabel.port.title) {
                        TextField(
                            "Port",
                            value: $companionPort,
                            format: .number.grouping(.never)
                        )
                        .settingsTextFieldChrome()
                        .frame(width: 96)
                    }
                }
            }
        }

        if companionEnabled, runtimeManager.companionRunning {
            companionPairingSection
            companionDevicesView
            companionConnectionsView
        }
    }

    /// One-time pairing code as a QR: it carries the address, the code and the
    /// certificate to pin, and stops working after a few minutes or one use.
    @ViewBuilder
    private var companionPairingSection: some View {
        let allowNetwork = companionAllowNetwork
        CompanionLoaded(id: allowNetwork, interval: nil, load: { Self.companionEndpoints(allowNetwork: allowNetwork) }) { endpoints in
            if allowNetwork, let address = endpoints?.first?.address {
                settingsSection(String(localized: "Pair your iPhone")) {
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        let offer = runtimeManager.companionPairing
                        let remaining = offer.map { $0.expiresAt.timeIntervalSince(context.date) } ?? 0
                        HStack(alignment: .center, spacing: 16) {
                            if let offer, remaining > 0 {
                                CompanionPairingQR(link: offer.link)
                            }
                            VStack(alignment: .leading, spacing: 8) {
                                SettingsRowText(
                                    title: String(localized: "Scan with the Mokun companion app"),
                                    detail: remaining > 0
                                        ? String(localized: "The code works once and expires in \(Int(remaining / 60)):\(String(format: "%02d", Int(remaining) % 60)).")
                                        : String(localized: "The code has expired. Create a new one to pair a phone.")
                                )
                                HStack(spacing: 8) {
                                    Button("New code") {
                                        Task { @MainActor in
                                            await runtimeManager.newCompanionPairing(address: address)
                                        }
                                    }
                                    .buttonStyle(MokunSecondaryButtonStyle())
                                    if let offer, remaining > 0 {
                                        MokunToolbarButton(systemImage: "doc.on.doc", help: "Copy pairing link") {
                                            ConcealedPasteboard.copy(offer.link)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                // A fresh code on open, and again once a phone used the last one.
                .task(id: "\(address)-\(runtimeManager.companionDevices.count)") {
                    await runtimeManager.newCompanionPairing(address: address)
                }
            }
        }
    }

    /// Paired phones, each revocable on its own.
    @ViewBuilder
    private var companionDevicesView: some View {
        settingsSection(
            String(localized: "Paired devices"),
            subtitle: String(localized: "Revoking a phone disconnects it at once; it must pair again with a new code.")
        ) {
            if runtimeManager.companionDevices.isEmpty {
                SettingsRow(title: String(localized: "No phone is paired yet."))
            }
            ForEach(runtimeManager.companionDevices) { device in
                SettingsRow(
                    title: device.name,
                    detail: device.lastSeenAt.map {
                        String(localized: "Last seen \(MokunRelativeAge.text(sinceMilliseconds: $0))")
                    } ?? String(localized: "Never connected")
                ) {
                    Button("Revoke") {
                        Task { @MainActor in
                            await runtimeManager.revokeCompanionDevice(device)
                        }
                    }
                    .buttonStyle(MokunSecondaryButtonStyle())
                }
            }
        }
        .task {
            while !Task.isCancelled {
                await runtimeManager.refreshCompanionDevices()
                try? await Task.sleep(for: .seconds(5))
            }
        }
    }

    /// Addresses the phone can use for the current bind scope: loopback only
    /// until the user opts into other devices (runtime `MOKUN_COMPANION_BIND`).
    /// Walks the interface table, so it runs off the main actor (`CompanionLoaded`).
    nonisolated private static func companionEndpoints(allowNetwork: Bool) -> [(label: String, address: String)] {
        allowNetwork
            ? companionHostCandidates()
            : [(label: String(localized: "This Mac"), address: "127.0.0.1")]
    }

    /// The port goes in as text: Int interpolation would group it (de_DE → "8.790").
    private var companionRunningStatusText: String {
        if runtimeManager.companionRunning {
            let port = runtimeManager.companionPort ?? companionPort
            return String(localized: "Running on port \(String(port))")
        }
        return String(localized: "Not running")
    }

    /// Recent connection audit (JSONL written by the companion runtime):
    /// connects/disconnects and auth failures, with a revoke-all shortcut.
    @ViewBuilder
    var companionConnectionsView: some View {
        CompanionLoaded(id: runtimeManager.companionRunning, interval: .seconds(5), load: { RuntimeManager.readCompanionAudit(limit: 8) }) { loaded in
            if let events = loaded, !events.isEmpty {
                companionConnectionsSection(events)
            }
        }
    }

    @ViewBuilder
    private func companionConnectionsSection(_ events: [RuntimeManager.CompanionAuditEvent]) -> some View {
        settingsSection(
            String(localized: "Recent connections"),
            subtitle: String(localized: "Which phone connected, and which one approved an ask.")
        ) {
            ForEach(events) { event in
                HStack(spacing: 8) {
                    MokunSymbolImage(name: companionAuditIcon(event), pointSize: MokunIconSize.inline, weight: .regular)
                        .foregroundStyle(
                            event.isFailure ? MokunTheme.danger : MokunTheme.inkSecondary
                        )
                        .frame(width: 16)
                    Text(event.at.formatted(date: .abbreviated, time: .shortened))
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    Text(companionAuditLabel(event))
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                    if let device = event.device {
                        Text(device)
                            .font(MokunType.chrome(MokunType.body, weight: .medium))
                            .foregroundStyle(MokunTheme.ink)
                    }
                    Text(event.remote.replacingOccurrences(of: "::ffff:", with: ""))
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    if let detail = event.detail {
                        Text(detail)
                            .font(MokunType.chrome(MokunType.body))
                            .foregroundStyle(MokunTheme.inkSecondary)
                    }
                    Spacer()
                }
            }
        }
    }

    func companionAuditIcon(_ event: RuntimeManager.CompanionAuditEvent) -> String {
        switch event.type {
        case "ws_connect": return "iphone.and.arrow.forward"
        case "ws_disconnect": return "iphone.slash"
        case "lockout": return "lock.fill"
        case "approval": return "checkmark.shield"
        default: return "exclamationmark.triangle.fill"
        }
    }

    func companionAuditLabel(_ event: RuntimeManager.CompanionAuditEvent) -> String {
        switch event.type {
        case "ws_connect": return String(localized: "connected", comment: "Companion audit: a phone connected")
        case "ws_disconnect": return String(localized: "disconnected", comment: "Companion audit: a phone disconnected")
        case "approval": return String(localized: "approved", comment: "Companion audit: a phone answered a permission ask or changed the approval mode")
        case "lockout": return String(localized: "locked out", comment: "Companion audit: too many failed attempts")
        default: return String(localized: "auth failed", comment: "Companion audit: a pairing attempt was rejected")
        }
    }

    /// QR the iOS app scans to pair: the runtime builds the link
    /// (`mokun-companion://pair?url=…&code=…&fp=…&exp=…`), this only draws it.
    /// Transparent background + centered Mokun logo (H correction for cover).
    fileprivate static func companionPairingQR(link payload: String) -> NSImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(payload.utf8)
        filter.correctionLevel = "H"
        guard let output = filter.outputImage else { return nil }

        let scale: CGFloat = 10
        let scaled = output.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        let colorized = scaled.applyingFilter(
            "CIFalseColor",
            parameters: [
                "inputColor0": CIColor(red: 0.12, green: 0.10, blue: 0.09, alpha: 1),
                "inputColor1": CIColor(red: 0, green: 0, blue: 0, alpha: 0)
            ]
        )

        let size = CGSize(width: colorized.extent.width, height: colorized.extent.height)
        guard size.width > 0, size.height > 0 else { return nil }

        let image = NSImage(size: size)
        image.lockFocus()
        defer { image.unlockFocus() }

        if let cg = CIContext(options: nil).createCGImage(colorized, from: colorized.extent) {
            NSGraphicsContext.current?.cgContext.interpolationQuality = .none
            NSImage(cgImage: cg, size: size).draw(in: CGRect(origin: .zero, size: size))
        }

        let logoSide = size.width * 0.22
        let padSide = logoSide * 1.28
        let padRect = CGRect(
            x: (size.width - padSide) / 2,
            y: (size.height - padSide) / 2,
            width: padSide,
            height: padSide
        )
        let logoRect = CGRect(
            x: (size.width - logoSide) / 2,
            y: (size.height - logoSide) / 2,
            width: logoSide,
            height: logoSide
        )

        let padPath = NSBezierPath(roundedRect: padRect, xRadius: padSide * 0.18, yRadius: padSide * 0.18)
        NSColor.white.withAlphaComponent(0.92).setFill()
        padPath.fill()

        if let logo = NSImage(named: "mokun-logo") {
            logo.draw(
                in: logoRect,
                from: .zero,
                operation: .sourceOver,
                fraction: 1,
                respectFlipped: true,
                hints: [.interpolation: NSImageInterpolation.high]
            )
        }

        return image
    }

    nonisolated private static func companionHostCandidates() -> [(label: String, address: String)] {
        var addresses: [String] = []
        var ifaddr: UnsafeMutablePointer<ifaddrs>? = nil
        guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return [] }
        defer { freeifaddrs(ifaddr) }
        for ptr in sequence(first: first, next: { $0.pointee.ifa_next }) {
            let ifa = ptr.pointee
            guard let sa = ifa.ifa_addr, sa.pointee.sa_family == UInt8(AF_INET) else { continue }
            guard (Int32(ifa.ifa_flags) & IFF_LOOPBACK) == 0 else { continue }
            var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(
                sa, socklen_t(sa.pointee.sa_len),
                &host, socklen_t(host.count),
                nil, 0, NI_NUMERICHOST
            ) == 0 else { continue }
            addresses.append(String(decoding: host.prefix { $0 != 0 }.map(UInt8.init(bitPattern:)), as: UTF8.self))
        }
        return CompanionHostRanking.rank(addresses, primary: CompanionHostRanking.defaultRouteAddress())
    }
}

/// Order of the companion's pairing addresses, shared with the Tauri client
/// through `contracts/companion-host-ranking.json`. The QR code carries the
/// first entry, so it must be the address the phone most likely shares: the
/// source address of the default route. Getifaddrs order alone put a direct
/// Ethernet link (e.g. a 10.x storage cable) ahead of the Wi-Fi LAN.
enum CompanionHostRanking {
    /// Every usable address once: the default-route address first, then the
    /// other private LAN addresses, then the rest (VPN / tailnet).
    static func rank(_ addresses: [String], primary: String?) -> [(label: String, address: String)] {
        var seen = Set<String>()
        let usable = addresses.filter { address in
            !address.hasPrefix("127.") && !address.hasPrefix("169.254.") && address != "0.0.0.0"
                && seen.insert(address).inserted
        }
        let head = usable.filter { $0 == primary }
        let lan = usable.filter { $0 != primary && isPrivateLANAddress($0) }
        let other = usable.filter { $0 != primary && !isPrivateLANAddress($0) }
        return (head + lan + other).map { address in
            (label: isPrivateLANAddress(address) ? "LAN" : String(localized: "Network", comment: "Companion address on a non-LAN network (VPN, tailnet)"), address: address)
        }
    }

    static func isPrivateLANAddress(_ address: String) -> Bool {
        if address.hasPrefix("192.168.") || address.hasPrefix("10.") { return true }
        let parts = address.split(separator: ".")
        guard parts.count >= 2,
              parts[0] == "172",
              let second = Int(parts[1]),
              (16...31).contains(second) else { return false }
        return true
    }

    /// Local IPv4 address the kernel picks for outbound traffic. `connect` on a
    /// UDP socket only selects the route — no packet is sent. Nil when offline.
    static func defaultRouteAddress() -> String? {
        let fd = socket(AF_INET, SOCK_DGRAM, 0)
        guard fd >= 0 else { return nil }
        defer { close(fd) }
        var remote = sockaddr_in()
        remote.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        remote.sin_family = sa_family_t(AF_INET)
        remote.sin_port = in_port_t(53).bigEndian
        remote.sin_addr.s_addr = inet_addr("1.1.1.1")
        let connected = withUnsafePointer(to: &remote) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard connected == 0 else { return nil }
        var local = sockaddr_in()
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let named = withUnsafeMutablePointer(to: &local) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &length) }
        }
        guard named == 0 else { return nil }
        var buffer = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
        guard inet_ntop(AF_INET, &local.sin_addr, &buffer, socklen_t(buffer.count)) != nil else { return nil }
        let address = String(decoding: buffer.prefix { $0 != 0 }.map(UInt8.init(bitPattern:)), as: UTF8.self)
        return address == "0.0.0.0" ? nil : address
    }
}


/// Runs a blocking read off the main actor and hands the result to its content,
/// again every `interval` when one is given; `body` never does the I/O itself.
private struct CompanionLoaded<ID: Hashable, Value: Sendable, Content: View>: View {
    let id: ID
    let interval: Duration?
    let load: @Sendable () -> Value
    @ViewBuilder let content: (Value?) -> Content
    @State private var value: Value?

    /// The task hangs on a zero-size anchor: content that renders nothing until the
    /// value arrives never appears, so a task on it would never start.
    var body: some View {
        ZStack(alignment: .topLeading) {
            Color.clear
                .frame(width: 0, height: 0)
                .task(id: id) {
                    let load = load
                    repeat {
                        value = await Task.detached(priority: .utility) { load() }.value
                        guard let interval else { return }
                        try? await Task.sleep(for: interval)
                    } while !Task.isCancelled
                }
            content(value)
        }
    }
}

/// The pairing QR, drawn once per link instead of on every clock tick.
private struct CompanionPairingQR: View {
    let link: String
    @State private var image: NSImage?

    var body: some View {
        Group {
            if let image {
                Image(nsImage: image)
                    .interpolation(.none)
                    .resizable()
            } else {
                Color.clear
            }
        }
        .frame(width: 132, height: 132)
        .task(id: link) { image = SettingsView.companionPairingQR(link: link) }
    }
}
