import MokunGUIKit
import SwiftUI

struct ComposerCommandPalette: View {
    let suggestions: [ComposerSlashCommand]
    let selectedIndex: Int
    let onSelect: (ComposerSlashCommand) -> Void

    private static let rowHeight: CGFloat = 28
    private static let headingHeight: CGFloat = 24
    private static let maxListHeight: CGFloat = 360
    /// Lines the descriptions of short names up.
    private static let nameColumn: CGFloat = 116

    private static func groupTitle(_ group: String?) -> String? {
        switch group {
        case "recent": return String(localized: "Recently used", comment: "Command palette section")
        case "mokun": return String(localized: "Mokun")
        case "skills": return String(localized: "Your skills", comment: "Command palette section")
        case "commands": return String(localized: "Commands")
        case "connections": return String(localized: "Connections")
        default: return nil
        }
    }

    private var sections: [(group: String?, commands: [ComposerSlashCommand])] {
        ComposerSlashCommand.sections(of: suggestions)
    }

    private var listHeight: CGFloat {
        let headings = sections.count { Self.groupTitle($0.group) != nil }
        return min(Self.maxListHeight, CGFloat(suggestions.count) * Self.rowHeight + CGFloat(headings) * Self.headingHeight)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Image(systemName: "command")
                    .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                    .accessibilityHidden(true)
                Text("Commands")
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkSecondary)
                Spacer()
                Text("↑↓ ↵")
                    .font(MokunType.mono(MokunType.badge))
                    .foregroundStyle(MokunTheme.inkMuted)
            }

            if suggestions.isEmpty {
                MokunEmptyState(compact: "No command matches")
            } else {
                commandList
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .mokunElevation(.overlay)
                .overlay(RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous).stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        )
    }

    private var commandList: some View {
        ScrollViewReader { proxy in
            ScrollView(.vertical) {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(sections, id: \.group) { group, commands in
                        if let title = Self.groupTitle(group) {
                            Text(verbatim: title)
                                .mokunSectionLabel()
                                .frame(height: Self.headingHeight, alignment: .bottomLeading)
                        }
                        ForEach(commands) { row($0) }
                    }
                }
            }
            .mokunScrollCue()
            .frame(maxHeight: listHeight)
            .onChange(of: selectedIndex) { _, newIndex in
                guard suggestions.indices.contains(newIndex) else { return }
                let command = suggestions[newIndex]
                withAnimation(MokunMotion.quick) {
                    proxy.scrollTo(command.id, anchor: .center)
                }
            }
        }
    }

    private func row(_ command: ComposerSlashCommand) -> some View {
        let isSelected = suggestions.indices.contains(selectedIndex) && suggestions[selectedIndex].id == command.id
        let words = [command.argumentHint, command.detail.isEmpty ? command.label : command.detail]
            .compactMap { $0 }.joined(separator: " · ")
        return Button { onSelect(command) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(verbatim: "/\(command.id)")
                    .font(MokunType.mono(MokunType.label, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .frame(minWidth: Self.nameColumn, alignment: .leading)
                    .layoutPriority(1)
                Text(verbatim: words)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .lineLimit(1)
            .padding(.horizontal, 10)
            .frame(height: Self.rowHeight)
            .background(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous).fill(isSelected ? MokunTheme.accent.opacity(MokunOpacity.tint) : Color.clear))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(words)
        .id(command.id)
    }
}
