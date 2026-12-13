import SwiftUI

/// The Chats tab: a way to start a chat in this project on top, the project's chats below under the sidebar's date
/// groups, and a compact overview of what the project holds beside them.
struct ProjectHomeChatsTab: View {
    let project: ChatProject
    let list: SessionListViewModel
    let moveModel: ChatSessionMoveModel
    let glance: ProjectHomeGlance
    /// Starts a chat in this project with the composer's text and files; false when it did not start.
    let onStartChat: @MainActor @Sendable (ComposerStartRequest) async -> Bool

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    private var chats: [SessionSummary] { list.tree.sessions(ofProject: project.id) }

    var body: some View {
        VStack(alignment: .leading, spacing: 32) {
            StartComposerBlock(
                target: ComposerStartTarget(
                    placeholder: String(localized: "Start a chat in \(project.name)"), start: onStartChat
                )
            )
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 24) {
                    chatsColumn
                    glanceColumn.frame(width: ProjectHomeGlanceView.width)
                }
                VStack(alignment: .leading, spacing: 24) {
                    chatsColumn
                    glanceColumn
                }
            }
        }
    }

    // MARK: Chats

    private var chatsColumn: some View {
        chatList.frame(minWidth: 360, maxWidth: .infinity, alignment: .topLeading)
    }

    @ViewBuilder
    private var chatList: some View {
        if list.isLoading && chats.isEmpty {
            MokunListSkeleton(rows: 4, rowHeight: MokunControlSize.row)
        } else if chats.isEmpty {
            MokunEmptyState(compact: "No chats yet")
                .frame(maxWidth: .infinity, minHeight: MokunControlSize.row * 2, alignment: .center)
        } else {
            let fileCounts = ProjectHomeChatList.fileCounts(glance.libraryEntries)
            ProjectHomeChatGroups(chats: chats, scope: project.id) { session in
                row(session, fileCount: fileCounts[session.id] ?? 0)
            }
        }
    }

    private func row(_ session: SessionSummary, fileCount: Int) -> some View {
        SessionListRow(
            session: session,
            isSelected: false,
            status: SessionRowStatus(apiService.sessionActivity[session.id]),
            isDone: apiService.unseenCompletions.contains(session.id),
            homeDetail: SessionRowHomeDetail(
                subtitle: ProjectHomeChatList.previewLine(session.preview, title: session.title), fileCount: fileCount, dateText: ProjectHomeChatList.dateText(millis: session.updatedAt)
            ),
            isRenaming: list.renamingId == session.id,
            renameText: Bindable(list).renameText,
            onTap: { list.openSession(id: session.id, apiService: apiService, appState: appState) },
            onRenameCommit: { list.commitRename(session, apiService: apiService, appState: appState) },
            onRenameCancel: { list.renamingId = nil },
            onRenameStart: { list.startRename(session) },
            onDelete: { list.confirmDelete(session) },
            onTogglePin: { list.setPinned(session, pinned: !session.isPinned, apiService: apiService, appState: appState) },
            onToggleArchive: { list.setArchived(session, archived: true, apiService: apiService, appState: appState) },
            onMoveToProject: { moveModel.begin(session, sourceProjectId: project.id) },
            onMakeAgent: { list.makeAgent(from: session, apiService: apiService, appState: appState) }
        )
    }

    // MARK: Overview

    private var glanceColumn: some View {
        ProjectHomeGlanceView(
            glance: glance,
            onEditInstructions: { appState.showProjectHomeSection(.instructions) },
            onShowFiles: { appState.projectHomeTab = .files },
            onAddReadOnlyFolder: { appState.showProjectHomeSection(.sources) }
        )
    }
}

extension View {
    /// The panel every block of a project home sits in.
    func homeCard() -> some View {
        background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
        )
        .mokunElevation(.raised)
    }
}

/// A project home's chats under the sidebar's date groups, an automation's runs folded into one row. Both
/// homes use it; `row` draws one chat.
struct ProjectHomeChatGroups<Row: View>: View {
    let chats: [SessionSummary]
    let scope: String
    @ViewBuilder let row: (SessionSummary) -> Row

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var disclosure = ProjectTreeDisclosure()

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 6) {
            ForEach(ProjectHomeChatList.groups(chats, scope: scope)) { group in
                Text(group.bucket.title)
                    .mokunTier(.group)
                    .padding(.horizontal, 12)
                    .padding(.top, 10)
                    .accessibilityAddTraits(.isHeader)
                ForEach(group.items) { item in itemView(item) }
            }
        }
    }

    @ViewBuilder
    private func itemView(_ item: ChatListItem) -> some View {
        switch item {
        case .chat(let session):
            row(session)
        case .runs(let runs):
            let isOpen = disclosure.isFoldOpen(runs, openSessionId: appState.selectedSessionId)
            ProjectHomeRunsRow(
                runs: runs,
                isOpen: isOpen,
                isPinnedOpen: runs.contains(appState.selectedSessionId),
                mark: runs.mark(
                    activity: apiService.sessionActivity,
                    unseen: apiService.unseenCompletions,
                    openSessionId: appState.selectedSessionId
                ),
                onToggle: { withAnimation(MokunMotion.standard) { disclosure.toggleFold(runs.id) } }
            )
            if isOpen {
                ForEach(runs.sessions) { session in
                    row(session).padding(.leading, ProjectTreeMetrics.chatInset)
                }
            }
        }
    }
}
