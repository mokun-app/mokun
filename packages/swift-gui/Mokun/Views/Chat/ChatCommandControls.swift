import MokunGUIKit
import SwiftUI

struct ComposerCommandPalette: View {
    let suggestions: [ComposerSlashCommand]
    let selectedIndex: Int
    let onSelect: (ComposerSlashCommand) -> Void

    private var categoryOrder: [String] { ComposerSlashCommand.categoryOrder }
    private let maxVisibleRows = 8
    private let rowHeight: CGFloat = 44

    /// Section heading for a category id (`categoryOrder`); the id itself stays English.
    private static func categoryTitle(_ category: String) -> String {
        switch category {
        case "Skill": return String(localized: "Skill", comment: "Command palette section")
        case "Create": return String(localized: "Create", comment: "Command palette section")
        case "Analyze": return String(localized: "Analyze", comment: "Command palette section")
        case "Code": return String(localized: "Code", comment: "Command palette section")
        default: return category
        }
    }

    private var grouped: [(String, [ComposerSlashCommand])] {
        categoryOrder.compactMap { category in
            let commands = suggestions.filter { $0.category.caseInsensitiveCompare(category) == .orderedSame }
            return commands.isEmpty ? nil : (category, commands)
        }
    }

    private var uncategorized: [ComposerSlashCommand] {
        let known = Set(grouped.flatMap(\.1))
        return suggestions.filter { !known.contains($0) }
    }

    private func absoluteIndex(for command: ComposerSlashCommand) -> Int {
        suggestions.firstIndex(of: command) ?? 0
    }

    private var scrollHeight: CGFloat {
        let visibleRows = min(suggestions.count, maxVisibleRows)
        let categoryHeaders = grouped.count + (uncategorized.isEmpty ? 0 : 1)
        return CGFloat(visibleRows) * rowHeight + CGFloat(categoryHeaders) * 18 + 8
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

            ScrollViewReader { proxy in
                ScrollView(.vertical, showsIndicators: true) {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(grouped, id: \.0) { category, commands in
                            commandSection(title: Self.categoryTitle(category), commands: commands)
                        }
                        if !uncategorized.isEmpty {
                            commandSection(title: String(localized: "Other"), commands: uncategorized)
                        }
                    }
                    .padding(.vertical, 2)
                }
                .frame(maxHeight: scrollHeight)
                .onChange(of: selectedIndex) { _, newIndex in
                    guard suggestions.indices.contains(newIndex) else { return }
                    let command = suggestions[newIndex]
                    withAnimation(MokunMotion.quick) {
                        proxy.scrollTo(command.id, anchor: .center)
                    }
                }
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

    @ViewBuilder
    private func commandSection(title: String, commands: [ComposerSlashCommand]) -> some View {
        Text(verbatim: title)
            .mokunSectionLabel()

        ForEach(commands) { command in
            let isSelected = absoluteIndex(for: command) == selectedIndex
            Button { onSelect(command) } label: {
                HStack(spacing: 10) {
                    Image(systemName: command.icon)
                        .font(MokunType.glyph(MokunIconSize.control, weight: .semibold))
                        .foregroundStyle(isSelected ? .white : MokunTheme.accent)
                        .frame(width: MokunControlSize.compactIcon, height: MokunControlSize.compactIcon)
                        .background(RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous).fill(isSelected ? MokunTheme.accent.opacity(MokunOpacity.nearSolid) : MokunTheme.accent.opacity(MokunOpacity.tint)))
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text("/\(command.id)")
                                .font(MokunType.mono(MokunType.label, weight: .semibold))
                            Text(command.label)
                                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                        }
                        .foregroundStyle(MokunTheme.ink)
                        if !command.detail.isEmpty {
                            Text(command.detail)
                                .font(MokunType.chrome(MokunType.caption))
                                .foregroundStyle(MokunTheme.inkMuted)
                                .lineLimit(2)
                        }
                    }
                    Spacer(minLength: 8)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .background(RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous).fill(isSelected ? MokunTheme.accent.opacity(MokunOpacity.tint) : Color.clear))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .id(command.id)
        }
    }
}
