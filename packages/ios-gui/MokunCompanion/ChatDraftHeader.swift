import SwiftUI

/// The draft's centre title: "Chats ⌄" or "‹> repo ⌄", one menu of the places a new chat can start: the
/// chat projects, then the Mac's repos for code chats. An incognito draft lives in no project, so it reads
/// "Incognito" and offers none.
struct DraftProjectMenu: View {
    let draft: DraftChat
    /// The composer as it is now, handed to the new surface when the choice moves to another runtime.
    var carry: () -> DraftCarry = { DraftCarry() }
    @Environment(\.chatShell) private var shell

    var body: some View {
        if draft.incognito {
            Text("Incognito")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .semibold))
                .foregroundStyle(CompanionTheme.ink)
        } else {
            Menu {
                chatSection
                codeSection
            } label: {
                HStack(spacing: CompanionSpace.s4) {
                    if draft.codeProject != nil {
                        Image(systemName: "chevron.left.forwardslash.chevron.right")
                            .companionFont(CompanionTheme.chrome(CompanionIconSize.caption, weight: .semibold))
                            .accessibilityHidden(true)
                    }
                    Text(ChatDraftPolicy.pickerTitle(draft, generic: String(localized: "Chats")))
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .semibold))
                        .lineLimit(1)
                    Image(systemName: "chevron.down")
                        .companionFont(CompanionTheme.chrome(CompanionIconSize.chevron, weight: .semibold))
                }
                .foregroundStyle(CompanionTheme.ink)
            }
            .accessibilityLabel("Project")
        }
    }

    private var chatSection: some View {
        Section {
            chatChoice(nil, name: String(localized: "Chats"))
            ForEach(shell.picker.chatProjects, id: \.id) { chatChoice($0, name: $0.name) }
        }
    }

    @ViewBuilder
    private var codeSection: some View {
        if !shell.picker.repos.isEmpty {
            Section("Code") {
                ForEach(shell.picker.repos) { repoChoice($0) }
                if !shell.picker.moreRepos.isEmpty {
                    Menu("More") { ForEach(shell.picker.moreRepos) { repoChoice($0) } }
                }
            }
        }
    }

    private func chatChoice(_ project: DraftProject?, name: String) -> some View {
        let selected = draft.codeProject == nil && project == draft.project
        return pick(.chat(project)) { Label { Text(name) } icon: { check(selected) } }
    }

    private func repoChoice(_ repo: CodeProject) -> some View {
        let selected = draft.codeProject?.projectId == repo.projectId
        return pick(.code(repo)) {
            Label {
                Text(repo.name)
                if repo.live { Text("Running") }
            } icon: { check(selected) }
        }
    }

    @ViewBuilder
    private func check(_ selected: Bool) -> some View {
        if selected { Image(systemName: "checkmark") }
    }

    private func pick<Content: View>(_ destination: DraftDestination, @ViewBuilder label: () -> Content) -> some View {
        Button {
            Haptics.selection()
            shell.retargetDraft(destination, carry())
        } label: {
            label()
        }
    }
}

/// The ghost at the draft's trailing edge: while on, the first send starts an incognito chat.
struct DraftIncognitoToggle: View {
    let isOn: Bool
    @Environment(\.chatShell) private var shell

    var body: some View {
        Button {
            Haptics.selection()
            shell.setDraftIncognito(!isOn)
        } label: {
            CompanionSymbolImage(name: CompanionSymbol.incognito, size: CompanionIconSize.toolbar)
                .foregroundStyle(isOn ? CompanionTheme.ink : CompanionTheme.inkSecondary)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("New incognito chat")
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}
