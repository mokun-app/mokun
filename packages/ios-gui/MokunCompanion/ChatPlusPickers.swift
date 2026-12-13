import SwiftUI

struct ChatPlusChoice: Identifiable, Equatable {
    let id: String
    let label: String
    let systemImage: String?
    let enabled: Bool
    /// Header of the group the row sits under; rows without one share a headerless list.
    var section: String? = nil
    /// A paused row: greyed, not selectable, with the reason beside it; VoiceOver reads `pausedLabel`.
    var pausedReason: String? = nil
    var pausedLabel: String? = nil
}

/// A pushed "+" page: one setting's options with the current one ticked.
struct ChatPlusChoiceList: View {
    let title: String
    let choices: [ChatPlusChoice]
    let selection: String?
    var footer: String? = nil
    let onSelect: (String) -> Void

    private var sections: [(title: String?, rows: [ChatPlusChoice])] {
        var out: [(title: String?, rows: [ChatPlusChoice])] = []
        for choice in choices {
            if let last = out.indices.last, out[last].title == choice.section {
                out[last].rows.append(choice)
            } else {
                out.append((choice.section, [choice]))
            }
        }
        return out
    }

    var body: some View {
        List {
            ForEach(Array(sections.enumerated()), id: \.offset) { _, group in
                if let title = group.title, !title.isEmpty {
                    Section(title) { rows(group.rows) }
                } else {
                    rows(group.rows)
                }
            }
            if let footer {
                Text(footer)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .listRowBackground(Color.clear)
            }
        }
        .scrollContentBackground(.hidden)
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder
    private func rows(_ rows: [ChatPlusChoice]) -> some View {
        ForEach(rows) { choice in
            if let reason = choice.pausedReason {
                pausedRow(choice, reason: reason)
            } else {
                selectableRow(choice)
            }
        }
    }

    private func pausedRow(_ choice: ChatPlusChoice, reason: String) -> some View {
        HStack(spacing: CompanionSpace.s10) {
            Text(choice.label)
                .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
                .lineLimit(1)
            Spacer(minLength: CompanionSpace.s8)
            Text(reason)
                .companionFont(CompanionTheme.chrome(CompanionType.caption))
        }
        .foregroundStyle(CompanionTheme.inkMuted)
        .listRowBackground(CompanionTheme.panelBackground)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(choice.pausedLabel ?? "\(choice.label), \(reason)")
    }

    private func selectableRow(_ choice: ChatPlusChoice) -> some View {
        Button {
            Haptics.selection()
            onSelect(choice.id)
        } label: {
            HStack(spacing: CompanionSpace.s10) {
                if let symbol = choice.systemImage {
                    Image(systemName: symbol)
                        .foregroundStyle(CompanionTheme.inkSecondary)
                        .accessibilityHidden(true)
                }
                Text(choice.label)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(1)
                Spacer(minLength: CompanionSpace.s8)
                if choice.id == selection {
                    Image(systemName: "checkmark")
                        .foregroundStyle(CompanionTheme.ink)
                        .accessibilityLabel("Selected")
                }
            }
        }
        .buttonStyle(.plain)
        .disabled(!choice.enabled)
        .listRowBackground(CompanionTheme.panelBackground)
    }
}
