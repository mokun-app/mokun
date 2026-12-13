import SwiftUI

/// Sheet listing composer commands (skills + builtin slash commands) from
/// `listComposerCommands`. Picking one inserts `/<id> ` into the composer —
/// the runtime resolves typed slashes itself, so no commandHint round-trip
/// is needed from the phone.
struct CommandPickerView: View {
    @EnvironmentObject var api: CompanionAPI
    @Environment(\.dismiss) private var dismiss
    let onPick: (CommandHint) -> Void

    @State private var commands: [CommandHint] = []
    @State private var loaded = false
    @State private var searchText = ""

    private var filtered: [CommandHint] {
        let query = searchText.trimmingCharacters(in: .whitespaces).lowercased()
        guard !query.isEmpty else { return commands }
        return commands.filter {
            $0.id.lowercased().contains(query)
                || ($0.label ?? "").lowercased().contains(query)
                || ($0.detail ?? "").lowercased().contains(query)
        }
    }

    private var skills: [CommandHint] { filtered.filter(\.isSkill) }
    private var builtins: [CommandHint] { filtered.filter { !$0.isSkill } }

    var body: some View {
        NavigationStack {
            Group {
                if !loaded {
                    ProgressView()
                } else if filtered.isEmpty {
                    CompanionEmptyState(title: Text("No commands"), systemImage: "command")
                } else {
                    List {
                        if !skills.isEmpty {
                            Section {
                                ForEach(skills) { row(for: $0) }
                            } header: { sectionHeader(String(localized: "Skills")) }
                        }
                        if !builtins.isEmpty {
                            Section {
                                ForEach(builtins) { row(for: $0) }
                            } header: { sectionHeader(String(localized: "Commands")) }
                        }
                    }
                    .scrollContentBackground(.hidden)
                }
            }
            .companionGroundBackground()
            .navigationTitle("Skills & Commands")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $searchText, placement: .navigationBarDrawer(displayMode: .always))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            .task {
                commands = await api.listCommands()
                loaded = true
            }
        }
    }

    private func row(for command: CommandHint) -> some View {
        Button {
            onPick(command)
            dismiss()
        } label: {
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                HStack(spacing: CompanionSpace.s6) {
                    Text("/\(command.id)")
                        .companionFont(CompanionTheme.mono(CompanionType.sectionTitle))
                        .foregroundStyle(CompanionTheme.ink)
                    if let label = command.label, label != command.id {
                        Text(label)
                            .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle))
                            .foregroundStyle(CompanionTheme.inkSecondary)
                            .lineLimit(1)
                    }
                }
                if let detail = command.detail, !detail.isEmpty {
                    Text(detail)
                        .companionFont(CompanionTheme.chrome(CompanionType.caption))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .lineLimit(2)
                }
            }
        }
        .buttonStyle(.plain)
        .listRowBackground(CompanionTheme.panelBackground)
    }

    private func sectionHeader(_ text: String) -> some View {
        Text(text)
            .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .semibold))
            .foregroundStyle(CompanionTheme.inkSecondary)
            .textCase(.uppercase)
            .kerning(0.8)
    }
}
