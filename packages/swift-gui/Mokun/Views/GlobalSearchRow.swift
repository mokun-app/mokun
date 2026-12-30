import SwiftUI

/// One palette row: leading glyph, title and second line with the matched spans highlighted, then an
/// optional quiet tag, the time label and — on the highlighted row — a ↵ keycap (an archived chat
/// keeps its Restore button).
struct GlobalSearchRow: View {
    let row: GlobalSearchCatalog.Row
    let isSelected: Bool
    let scope: GlobalSearchScope
    let onRestore: () -> Void

    var body: some View {
        PaletteRow(isSelected: isSelected) {
            GlobalSearchGlyph(row: row, isSelected: isSelected)
        } content: {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(isCode ? MokunType.mono(MokunType.monoCaption) : MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(isQuiet ? MokunTheme.inkMuted : MokunTheme.ink)
                    .lineLimit(1)
                if let secondary {
                    Text(secondary)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
            }
        } trailing: {
            if let tag {
                Text(tag)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            if let time {
                Text(time)
                    .font(MokunType.chrome(MokunType.caption))
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            if isSelected {
                if isArchivedChat {
                    Button("Restore", action: onRestore)
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                } else {
                    PaletteKeycap(label: "↵")
                }
            }
        }
    }

    private var hit: GlobalSearchHit? {
        guard case .hit(let hit) = row.content else { return nil }
        return hit
    }

    private var isArchivedChat: Bool { hit?.kind == .chat && hit?.archived == true }

    /// "Show all" is a quiet row: it names no result.
    private var isQuiet: Bool {
        if case .showAll = row.content { return true }
        return false
    }

    private var isCode: Bool {
        if case .line = row.content { return true }
        return false
    }

    private var tag: String? {
        switch row.content {
        case .hit(let hit): return GlobalSearchCatalog.tag(for: hit, scope: scope)
        case .automation(let automation): return automation.paused ? String(localized: "Paused") : nil
        default: return nil
        }
    }

    private var time: String? { hit.flatMap { GlobalSearchCatalog.timeLabel(for: $0, scope: scope) } }

    private var title: AttributedString {
        switch row.content {
        case .command(let command): return AttributedString(command.title)
        case .hit(let hit): return GlobalSearchCatalog.highlighted(hit.title, ranges: hit.titleRanges)
        case .line(_, let line):
            let shown = line.shown
            return QuickOpenHighlight.attributed(shown.text, positions: shown.positions, offset: 0)
        case .showAll(let group, let total, let atLeast):
            return AttributedString(GlobalSearchCatalog.showAllTitle(group, total: total, atLeast: atLeast))
        case .automation(let automation): return AttributedString(automation.title)
        case .setting(let setting): return AttributedString(setting.title)
        case .ask(let query): return AttributedString(String(localized: "Ask Mokun \u{201C}\(query)\u{201D}"))
        }
    }

    private var secondary: AttributedString? {
        switch row.content {
        case .hit(let hit): return hit.secondaryText(scope: scope)
        case .line(let path, let line): return AttributedString("\(path):\(line.line)")
        case .automation(let automation): return automation.detail.isEmpty ? nil : AttributedString(automation.detail)
        case .setting(let setting): return AttributedString(setting.category.title)
        default: return nil
        }
    }
}

private extension GlobalSearchHit {
    /// The second line as attributed text: the lead in the secondary ink and medium weight, the passage
    /// with its matched spans.
    func secondaryText(scope: GlobalSearchScope) -> AttributedString? {
        guard let line = GlobalSearchCatalog.secondary(for: self, scope: scope) else { return nil }
        var text = AttributedString()
        if let lead = line.lead?.nilIfEmpty {
            var run = AttributedString(lead)
            run.font = MokunType.chrome(MokunType.caption, weight: .medium)
            run.foregroundColor = MokunTheme.inkSecondary
            text += run
            if !line.text.isEmpty { text += AttributedString(" · ") }
        }
        return text + GlobalSearchCatalog.highlighted(line.text, ranges: line.ranges)
    }
}

/// The leading glyph: chats, commands and the other plain rows draw a bare symbol (accent when
/// highlighted); a project its badge; a file its kind tile.
private struct GlobalSearchGlyph: View {
    let row: GlobalSearchCatalog.Row
    let isSelected: Bool

    var body: some View {
        switch row.content {
        case .hit(let hit) where hit.kind == .project:
            ProjectIconBadge(iconId: hit.icon, colorId: hit.color, size: MokunControlSize.compactIcon, glyphSize: MokunIconSize.control)
        case .hit(let hit) where hit.kind == .artifact:
            let kind = InspectorArtifact.Kind.forExtension(URL(fileURLWithPath: hit.path ?? hit.title).pathExtension)
            MokunIconTile(systemImage: kind.icon, size: MokunControlSize.compactIcon, tint: kind.tileTint)
        case .showAll:
            Color.clear.frame(width: MokunControlSize.compactIcon, height: MokunControlSize.compactIcon)
        default:
            MokunSymbolImage(name: symbol, pointSize: MokunIconSize.control, weight: .medium)
                .foregroundStyle(isSelected ? MokunTheme.accent : MokunTheme.inkMuted)
                .frame(width: MokunControlSize.compactIcon, height: MokunControlSize.compactIcon)
        }
    }

    private var symbol: String {
        switch row.content {
        case .command(let command): return command.systemImage
        case .automation: return ChatDestination.agents.systemImage
        case .setting: return "gearshape"
        case .line: return "doc.text"
        case .ask: return "sparkles"
        default: return "bubble.left"
        }
    }
}
