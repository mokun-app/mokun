import SwiftUI

/// The DevTools drawer: the active tab's console and network log, laid over
/// the lower part of the page so the page keeps its size. Each row can go to
/// the chat as a chip.
struct BrowserDevtoolsDrawer: View {
    static let height: CGFloat = 186

    let store: BrowserDevtoolsStore
    let onAttach: (BrowserDevtoolsRowRef) -> Void

    var body: some View {
        VStack(spacing: 0) {
            MokunDivider(strength: .section)
            tabBar
            MokunDivider()
            content
        }
        .frame(height: Self.height)
        .background(MokunTheme.panelBackground)
        .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 12, y: -4)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("DevTools"))
    }

    private var tabBar: some View {
        HStack(spacing: 8) {
            MokunSegmentedControl(
                segments: [
                    .init(value: .console, title: "Console", help: "Console"),
                    .init(value: .network, title: "Network", help: "Network"),
                ],
                selection: store.list,
                accessibilityLabel: "DevTools",
                onSelect: { store.list = $0 }
            )
            badges
            Spacer(minLength: 8)
            if let newest = store.newestError {
                MokunToolbarLabelButton(title: "Attach error to chat", systemImage: "plus.bubble") {
                    onAttach(newest)
                }
            }
            MokunToolbarButton(systemImage: "chevron.down", help: "Hide DevTools") { store.setOpen(false) }
        }
        .padding(.horizontal, 8)
        .frame(height: MokunControlSize.row)
    }

    @ViewBuilder
    private var badges: some View {
        switch store.list {
        case .console:
            if store.console.counts.error > 0 {
                countBadge(store.console.counts.error, fill: MokunTheme.dangerSoft, ink: MokunTheme.danger)
            }
            if store.console.counts.warning > 0 {
                countBadge(store.console.counts.warning, fill: MokunTheme.warningSoft, ink: MokunTheme.warning)
            }
        case .network:
            countBadge(store.network.counts.total, fill: MokunTheme.panelMuted, ink: MokunTheme.inkSecondary)
            if store.network.counts.failed > 0 {
                countBadge(store.network.counts.failed, fill: MokunTheme.dangerSoft, ink: MokunTheme.danger)
            }
        }
    }

    private func countBadge(_ count: Int, fill: Color, ink: Color) -> some View {
        Text("\(count)")
            .font(MokunType.chrome(MokunType.badge, weight: .semibold))
            .monospacedDigit()
            .foregroundStyle(ink)
            .padding(.horizontal, 6)
            .frame(minWidth: 20, minHeight: 18)
            .background(fill, in: RoundedRectangle(cornerRadius: MokunRadius.badge, style: .continuous))
    }

    @ViewBuilder
    private var content: some View {
        let isEmpty = store.list == .console ? store.console.rows.isEmpty : store.network.rows.isEmpty
        if let error = store.error {
            note(error)
        } else if isEmpty {
            note(store.list == .console
                ? String(localized: "No console messages")
                : String(localized: "No network requests"))
        } else {
            ScrollView {
                LazyVStack(spacing: 0) {
                    switch store.list {
                    case .console:
                        ForEach(store.console.rows) { row in
                            BrowserDevtoolsConsoleLine(row: row) { onAttach(.init(list: .console, seq: row.seq)) }
                        }
                    case .network:
                        ForEach(store.network.rows) { row in
                            BrowserDevtoolsNetworkLine(row: row) { onAttach(.init(list: .network, seq: row.seq)) }
                        }
                    }
                }
            }
            .defaultScrollAnchor(.bottom)
        }
    }

    private func note(_ text: String) -> some View {
        Text(text)
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkMuted)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// A log row's frame: glyph, text, trailing facts and the chat action.
private struct BrowserDevtoolsLine<Trailing: View>: View {
    let glyph: String
    let tint: Color
    let wash: Color?
    let text: String
    let onAttach: () -> Void
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: glyph, pointSize: MokunIconSize.tiny, weight: .bold)
                .foregroundStyle(tint)
                .frame(width: 14)
            Text(text)
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(maxWidth: .infinity, alignment: .leading)
            trailing()
            Button("To chat", action: onAttach)
                .buttonStyle(.plain)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.accent)
        }
        .padding(.horizontal, 12)
        .frame(height: MokunControlSize.miniIcon)
        .background(wash ?? .clear)
        .help(text)
    }
}

private struct BrowserDevtoolsConsoleLine: View {
    let row: BrowserDevtoolsConsoleRow
    let onAttach: () -> Void

    var body: some View {
        BrowserDevtoolsLine(glyph: glyph, tint: tint, wash: wash, text: row.text, onAttach: onAttach) {
            if let source = row.source {
                Text(source)
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
        }
    }

    private var glyph: String {
        switch row.level {
        case "error": "xmark"
        case "warning": "exclamationmark"
        default: "chevron.right"
        }
    }

    private var tint: Color {
        switch row.level {
        case "error": MokunTheme.danger
        case "warning": MokunTheme.warning
        default: MokunTheme.inkMuted
        }
    }

    private var wash: Color? {
        switch row.level {
        case "error": MokunTheme.dangerSoft
        case "warning": MokunTheme.warningSoft
        default: nil
        }
    }
}

private struct BrowserDevtoolsNetworkLine: View {
    let row: BrowserDevtoolsNetworkRow
    let onAttach: () -> Void

    var body: some View {
        BrowserDevtoolsLine(
            glyph: row.isFailure ? "xmark" : (row.isPending ? "ellipsis" : "checkmark"),
            tint: row.isFailure ? MokunTheme.danger : MokunTheme.inkMuted,
            wash: row.isFailure ? MokunTheme.dangerSoft : nil,
            text: "\(row.method) \(BrowserDevtoolsFormat.requestPath(row.url))",
            onAttach: onAttach
        ) {
            Text(summary)
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(row.isFailure ? MokunTheme.danger : MokunTheme.inkMuted)
                .lineLimit(1)
        }
    }

    private var summary: String {
        var parts: [String] = []
        if let failed = row.failed { parts.append(failed) } else if let status = row.status { parts.append("\(status)") }
        if let duration = row.durationMs { parts.append(BrowserDevtoolsFormat.duration(ms: duration)) }
        return parts.joined(separator: " · ")
    }
}
