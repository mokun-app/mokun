import MokunGUIKit
import SwiftUI

/// Shown while no page is open: a hero with the address entry, this chat's running servers as cards
/// and the project's recent pages as tiles. Empty sections stay out; the hero alone is the page.
struct BrowserPaneLaunchpadView: View {
    let launchpad: BrowserPaneLaunchpad
    let open: (String) -> Void
    let focusAddress: () -> Void

    @ScaledMetric(relativeTo: .body) private var heroSide: CGFloat = 72
    @ScaledMetric(relativeTo: .body) private var markSide: CGFloat = 40
    @ScaledMetric(relativeTo: .body) private var tileMinWidth: CGFloat = 150

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: CompanionSpace.s24) {
                hero
                if !launchpad.servers.isEmpty {
                    section(Text("Running in this chat")) {
                        ForEach(launchpad.servers) { serverRow($0) }
                    }
                }
                if !launchpad.recent.isEmpty {
                    section(Text("Recently in this project")) {
                        LazyVGrid(
                            columns: [GridItem(.adaptive(minimum: tileMinWidth), spacing: CompanionSpace.s10, alignment: .top)],
                            spacing: CompanionSpace.s10
                        ) {
                            ForEach(launchpad.recent) { recentTile($0) }
                        }
                    }
                }
            }
            .padding(CompanionSpace.s16)
        }
        .companionBackground()
    }

    // MARK: Hero

    private var hero: some View {
        VStack(spacing: CompanionSpace.s12) {
            CompanionSymbolImage(name: "globe", size: CompanionIconSize.display)
                .foregroundStyle(CompanionTheme.inkSecondary)
                .frame(width: heroSide, height: heroSide)
                .background(CompanionTheme.chromeFill, in: RoundedRectangle(cornerRadius: CompanionRadius.emptyCard, style: .continuous))
                .accessibilityHidden(true)
            Text("New page")
                .companionFont(CompanionTheme.prose(CompanionType.panelTitle, weight: .semibold))
                .foregroundStyle(CompanionTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text("Open an address, or ask the chat to open a page.")
                .companionFont(CompanionTheme.chrome(CompanionType.label))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .multilineTextAlignment(.center)
            addressButton
        }
        .frame(maxWidth: .infinity)
        .padding(.top, CompanionSpace.s16)
    }

    private var addressButton: some View {
        Button {
            Haptics.tap()
            focusAddress()
        } label: {
            HStack(spacing: CompanionSpace.s8) {
                Image(systemName: "magnifyingglass")
                    .accessibilityHidden(true)
                Text("Address or search")
                Spacer(minLength: CompanionSpace.s0)
            }
            .companionFont(CompanionTheme.chrome(CompanionType.body))
            .foregroundStyle(CompanionTheme.inkMuted)
            .padding(.horizontal, CompanionSpace.s16)
            .padding(.vertical, CompanionSpace.s14)
            .background(Capsule().fill(CompanionTheme.panelBackground))
            .overlay(Capsule().stroke(CompanionTheme.border, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .padding(.top, CompanionSpace.s4)
    }

    // MARK: Sections

    private func section<Content: View>(_ title: Text, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s10) {
            title
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .semibold))
                .foregroundStyle(CompanionTheme.inkMuted)
                .accessibilityAddTraits(.isHeader)
            content()
        }
    }

    private func serverRow(_ server: BrowserPaneLaunchpad.Server) -> some View {
        let address = Self.shortAddress(server.url)
        return Button {
            Haptics.tap()
            open(server.url)
        } label: {
            HStack(spacing: CompanionSpace.s12) {
                mark(favicon: server.favicon, host: BrowserPaneFavicon.host(of: server.url), symbol: "server.rack")
                VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                    Text(address)
                        .companionFont(CompanionTheme.chrome(CompanionType.callout, weight: .semibold))
                        .foregroundStyle(CompanionTheme.ink)
                        .lineLimit(1)
                    if let detail = Self.serverDetail(server) {
                        Text(detail)
                            .companionFont(CompanionTheme.chrome(CompanionType.caption))
                            .foregroundStyle(CompanionTheme.inkMuted)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: CompanionSpace.s8)
                Image(systemName: "chevron.right")
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .accessibilityHidden(true)
            }
            .padding(CompanionSpace.s12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .modifier(CardBackground())
        }
        .buttonStyle(.plain)
    }

    private func recentTile(_ page: BrowserPaneLaunchpad.Recent) -> some View {
        let host = BrowserPaneFavicon.host(of: page.url)
        return Button {
            Haptics.tap()
            open(page.url)
        } label: {
            VStack(alignment: .leading, spacing: CompanionSpace.s8) {
                mark(favicon: page.favicon, host: host, symbol: "globe")
                VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                    Text(page.title.isEmpty ? Self.shortAddress(page.url) : page.title)
                        .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                        .foregroundStyle(CompanionTheme.ink)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    Text(host)
                        .companionFont(CompanionTheme.chrome(CompanionType.caption))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .lineLimit(1)
                }
            }
            .padding(CompanionSpace.s12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .modifier(CardBackground())
        }
        .buttonStyle(.plain)
    }

    // MARK: Marks

    /// The page icon in a square, else a letter tile tinted by host; `symbol` stands in for a server without a host letter.
    @ViewBuilder
    private func mark(favicon: String?, host: String, symbol: String) -> some View {
        let shape = RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous)
        Group {
            if let image = BrowserPaneFavicon.image(favicon) {
                Image(uiImage: image)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFit()
                    .padding(CompanionSpace.s8)
                    .background(CompanionTheme.chromeFill, in: shape)
            } else {
                let tints = CompanionTheme.markTints
                let tint = tints[BrowserPaneFavicon.tintIndex(host: host, count: tints.count)]
                Text(BrowserPaneFavicon.letter(host: host))
                    .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                    .foregroundStyle(tint)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(tint.opacity(CompanionOpacity.tintStrong), in: shape)
            }
        }
        .frame(width: markSide, height: markSide)
        .clipShape(shape)
        .accessibilityHidden(true)
    }

    // MARK: Text

    /// "my-script · Started 2 min ago", whichever parts the runtime sent.
    nonisolated static func serverDetail(_ server: BrowserPaneLaunchpad.Server, now: Date = Date()) -> String? {
        var parts: [String] = []
        if let name = server.scriptName, !name.isEmpty { parts.append(name) }
        if let started = server.startedAt {
            let formatter = RelativeDateTimeFormatter()
            formatter.unitsStyle = .short
            let since = formatter.localizedString(for: min(started, now), relativeTo: now)
            parts.append(String(localized: "Started \(since)"))
        }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    /// `https://host:port/path` without the scheme and a bare trailing slash.
    nonisolated static func shortAddress(_ url: String) -> String {
        var short = url
        if let range = short.range(of: "://") { short = String(short[range.upperBound...]) }
        return short.hasSuffix("/") ? String(short.dropLast()) : short
    }
}

private struct CardBackground: ViewModifier {
    func body(content: Content) -> some View {
        content.background(
            RoundedRectangle(cornerRadius: CompanionRadius.card, style: .continuous)
                .fill(CompanionTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.card, style: .continuous)
                        .stroke(CompanionTheme.borderSoft, lineWidth: 1)
                )
        )
    }
}
