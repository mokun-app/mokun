import SwiftUI

extension ChatView {
    /// The drawer button, a draft's project picker in the middle (an open chat leaves it free) and the chat's controls.
    @ToolbarContentBuilder
    var headerToolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) { ShellMenuButton() }
            .sharedBackgroundVisibility(.hidden)
        if let draft {
            ToolbarItem(placement: .principal) {
                DraftProjectMenu(draft: draft, carry: { DraftCarry(text: composerText, attachments: draftAttachments) })
            }
            if draft.codeProject == nil {
                ToolbarItem(placement: .topBarTrailing) { DraftIncognitoToggle(isOn: draft.incognito).opaqueChrome() }
                    .sharedBackgroundVisibility(.hidden)
            }
        } else {
            // An empty middle in place of the title; the navigation title still names the screen for VoiceOver.
            ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1).accessibilityHidden(true) }
                .sharedBackgroundVisibility(.hidden)
            ToolbarItem(placement: .topBarTrailing) { newChatButton.opaqueChrome() }
                .sharedBackgroundVisibility(.hidden)
            ToolbarItem(placement: .topBarTrailing) { moreMenu.opaqueChrome() }
                .sharedBackgroundVisibility(.hidden)
        }
    }

    /// A new chat from an open chat starts without a project, like the drawer's "New chat".
    private var newChatButton: some View {
        Button {
            if let code = session.codeProject {
                shell.newCodeChat(code)
                return
            }
            shell.newChat(nil)
        } label: {
            Image(systemName: "square.and.pencil")
                .companionFont(CompanionTheme.chrome(CompanionIconSize.toolbar, weight: .medium))
                .foregroundStyle(CompanionTheme.ink)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("New chat")
    }

    private var moreMenu: some View {
        Menu {
            Button {
                openInfo(infoSlot)
            } label: {
                Label("Chat info", systemImage: "info.circle")
            }
            Button {
                showBrowser = true
            } label: {
                Label("Browser", systemImage: "globe")
            }
            Button {
                renameText = session.title ?? ""
                renaming = true
            } label: {
                Label("Rename", systemImage: "pencil")
            }
            Button {
                archiveChat()
            } label: {
                Label("Archive", systemImage: "archivebox")
            }
            if isIncognito {
                Button(role: .destructive) {
                    shell.leaveChat()
                } label: {
                    Label("Leave incognito", systemImage: "eye.slash")
                }
            }
        } label: {
            Image(systemName: "ellipsis")
                .companionFont(CompanionTheme.chrome(CompanionIconSize.toolbar, weight: .medium))
                .foregroundStyle(CompanionTheme.ink)
                .frame(width: OpaqueChromeMetrics.side, height: OpaqueChromeMetrics.side)
                .overlay(alignment: .bottomTrailing) {
                    ChatInfoCountBadge(
                        count: ChatInfoFacts.menuBadge(runs: runMessages.compactMap(\.subAgentRun), tasks: backgroundTasks)
                    )
                }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("More")
    }

    var isIncognito: Bool { IncognitoChatPolicy.isIncognito(api.state, sessionId: session.id) }

    private func archiveChat() {
        Haptics.selection()
        Task {
            await api.setSessionArchived(id: session.id, archived: true)
        }
    }

    func saveRename() {
        let title = renameText.trimmingCharacters(in: .whitespaces)
        guard !title.isEmpty else { return }
        Haptics.success()
        Task { await api.renameSession(id: session.id, title: title) }
    }

    func openInfo(_ slot: ChatInfoSlot) {
        infoSlot = slot
        showInfo = true
    }

    var infoSheet: some View {
        ChatInfoSheet(
            title: session.displayTitle,
            slot: $infoSlot,
            runs: runMessages.compactMap(\.subAgentRun),
            backgroundTasks: backgroundTasks,
            sources: ChatInfoFacts.sources(messages),
            projectId: projectId,
            projectName: projectName,
            workspaceRoot: session.workspaceRoot,
            sessionId: session.id
        )
        .environmentObject(api)
        .environmentObject(mcp)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(CompanionTheme.sidebarBackground)
    }
}
