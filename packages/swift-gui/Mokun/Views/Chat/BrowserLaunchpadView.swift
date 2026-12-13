import SwiftUI

/// The pane without a page: a centred column with the new-page hero, this chat's running servers,
/// the project's scripts, the pages it visited and the shortcuts the pane really has. Empty
/// sections stay out; with nothing at all the hero stands alone.
struct BrowserLaunchpadView: View {
    let store: BrowserLaunchpadStore
    let sessionId: String?
    let onOpen: (String) -> Void
    let onFocusAddress: () -> Void

    /// The column's top edge sits this far down the pane.
    private static let topShare: CGFloat = 0.18

    var body: some View {
        let launchpad = store.launchpad(for: sessionId)
        GeometryReader { proxy in
            ScrollView {
                VStack(spacing: 32) {
                    BrowserLaunchpadHero(onFocusAddress: onFocusAddress)
                    if !launchpad.isEmpty {
                        VStack(alignment: .leading, spacing: 28) {
                            servers(launchpad.servers)
                            scripts(launchpad.scripts)
                            recent(launchpad.recent)
                        }
                    }
                    if let error = store.error {
                        Text(error)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.danger)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    BrowserShortcutHints()
                }
                .padding(.horizontal, 24)
                .padding(.top, max(32, proxy.size.height * Self.topShare))
                .padding(.bottom, 32)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
        }
    }

    // MARK: Sections

    @ViewBuilder
    private func servers(_ list: [BrowserLaunchpad.Server]) -> some View {
        if !list.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                BrowserLaunchpadHeading(title: "Running in this chat", systemImage: "server.rack")
                ForEach(list) { server in
                    BrowserLaunchpadServerCard(server: server) { onOpen(server.url) }
                }
            }
        }
    }

    @ViewBuilder
    private func scripts(_ list: [BrowserLaunchpad.Script]) -> some View {
        if !list.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                BrowserLaunchpadHeading(title: "Start from the project", systemImage: "play.square", hint: "package.json")
                VStack(spacing: 0) {
                    ForEach(Array(list.enumerated()), id: \.element.id) { index, script in
                        if index > 0 { MokunDivider(strength: .section) }
                        BrowserLaunchpadScriptRow(script: script) { startControl(script) }
                    }
                }
                .browserLaunchpadCard()
                .clipShape(RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous))
            }
        }
    }

    @ViewBuilder
    private func startControl(_ script: BrowserLaunchpad.Script) -> some View {
        if store.starting.contains(script.name) {
            MokunSpinner()
                .accessibilityLabel(Text("Starting \(script.name)"))
        } else if script.isRunning {
            MokunChip(tone: .success, size: .compact) { Text("Running") }
        } else {
            MokunToolbarButton(systemImage: "play.fill", help: "Start \(script.name)") {
                store.start(script: script.name, sessionId: sessionId)
            }
        }
    }

    @ViewBuilder
    private func recent(_ pages: [BrowserRecentPage]) -> some View {
        if !pages.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                BrowserLaunchpadHeading(title: "Recent in this project", systemImage: "clock")
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 8)], spacing: 8) {
                    ForEach(pages.prefix(BrowserLaunchpadFormat.recentLimit)) { page in
                        BrowserRecentPageTile(page: page) { onOpen(page.url) }
                    }
                }
            }
        }
    }
}

/// A running server: icon, what it is, where it listens and since when, and the way in.
private struct BrowserLaunchpadServerCard: View {
    let server: BrowserLaunchpad.Server
    let onOpen: () -> Void
    @State private var isHovered = false

    var body: some View {
        let title = server.scriptName ?? server.command
        let address = BrowserLaunchpadFormat.hostAndPort(server.url)
        HStack(spacing: 12) {
            BrowserSiteTile(
                favicon: server.favicon, name: title, host: address, systemImage: "server.rack")
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: title)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                if server.scriptName != nil {
                    Text(verbatim: server.command)
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                Text(verbatim: BrowserLaunchpadFormat.addressLine(address, startedAt: server.startedAt))
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            .lineLimit(1)
            Spacer(minLength: 8)
            Button("Open", action: onOpen)
                .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                .accessibilityLabel(Text("Open \(title)"))
        }
        .padding(12)
        .browserLaunchpadCard(isHovered: isHovered)
        .onHover { isHovered = $0 }
        .accessibilityElement(children: .contain)
    }
}

/// One project script in the list: its name, what it runs, its port when known, and one control.
private struct BrowserLaunchpadScriptRow<Control: View>: View {
    let script: BrowserLaunchpad.Script
    @ViewBuilder let control: () -> Control

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: script.name)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Text(verbatim: script.script)
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .lineLimit(1)
            Spacer(minLength: 8)
            if let port = script.port {
                Text(verbatim: ":\(port)")
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            control()
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
    }
}

/// A page the project visited: its icon, title and host; a click opens it.
private struct BrowserRecentPageTile: View {
    let page: BrowserRecentPage
    let onOpen: () -> Void
    @State private var isHovered = false

    var body: some View {
        let label = BrowserLaunchpadFormat.recentLabel(page)
        let host = BrowserLaunchpadFormat.hostAndPort(page.url)
        Button(action: onOpen) {
            HStack(spacing: 12) {
                BrowserSiteTile(
                    favicon: page.favicon, name: label, host: BrowserFavicon.host(of: page.url), size: MokunTileSize.xl)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: label)
                        .font(page.title.isEmpty
                            ? MokunType.mono(MokunType.monoCaption)
                            : MokunType.chrome(MokunType.bodySmall, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                    Text(verbatim: host)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                .lineLimit(1)
                Spacer(minLength: 0)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .browserLaunchpadCard(isHovered: isHovered)
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.panel))
        .onHover { isHovered = $0 }
        .help(Text(verbatim: page.url))
        .accessibilityLabel(Text(verbatim: label))
    }
}

enum BrowserLaunchpadFormat {
    /// Tiles the recent pages show.
    static let recentLimit = 8

    /// "localhost:5173" for an address.
    static func hostAndPort(_ url: String) -> String {
        guard let components = URLComponents(string: url), let host = components.host else { return url }
        return components.port.map { "\(host):\($0)" } ?? host
    }

    /// "localhost:5173 · 2 min. ago" — the address and how long ago the server started.
    static func addressLine(_ address: String, startedAt: Double, now: Date = Date()) -> String {
        guard startedAt > 0 else { return address }
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .short
        let since = formatter.localizedString(for: Date(timeIntervalSince1970: startedAt / 1000), relativeTo: now)
        return "\(address) · \(since)"
    }

    /// What a recent page is called: its title, else host and path.
    static func recentLabel(_ page: BrowserRecentPage) -> String {
        if !page.title.isEmpty { return page.title }
        let path = BrowserServerBadge.displayPath(of: page.url)
        return path == "/" ? hostAndPort(page.url) : path
    }

    /// The first letter or digit of `text`, uppercased; a dot when there is none.
    static func letter(_ text: String) -> String {
        text.first { $0.isLetter || $0.isNumber }.map { String($0).uppercased() } ?? "·"
    }
}
