// Views/SessionListView.swift
// Sidebar-embedded session list: nav rows, date-grouped chats (Chat tab: the project tree), the pinned Archive row.

import SwiftUI

struct SessionListView: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(DesignTabStore.self) private var designStore: DesignTabStore?
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(RecentProjectsStore.self) private var recentProjects
    @State private var viewModel: SessionListViewModel

    /// The project tree of `treeKind` (Chat's projects, Code's workspaces). The sidebar gives each mode its own
    /// identity, so a mode never inherits the other's rows.
    init(treeKind: ProjectKind = .chat) {
        _viewModel = State(initialValue: SessionListViewModel(listsAllProjects: true, treeKind: treeKind))
    }

    /// The workspaces the Code tree lists: the opened folders plus those the runtime reports chats for.
    private func refreshCodeWorkspaces() {
        guard viewModel.treeKind == .code else { return }
        let known = CodeWorkspaceTree.known(
            recents: recentProjects.projects.map { ($0.path, $0.name, $0.lastOpened) },
            sessions: viewModel.sessions,
            forgotten: recentProjects.forgotten,
            pinned: recentProjects.pinned,
            placement: recentProjects.order
        )
        if known != viewModel.codeWorkspaces { viewModel.codeWorkspaces = known }
    }

    private var isDesignTab: Bool { designStore?.clientSurface(for: appState.surfaceMode) == .design }
    /// Projects, Library and Automations rows (Code: Automations only); the Design tab has its own tree.
    private var showsDestinations: Bool { !isDesignTab }
    private var activeDestination: ChatDestination? { appState.visibleChatDestination(designTab: isDesignTab) }
    /// Chat tab only: incognito chats exist nowhere else.
    private var showsIncognito: Bool {
        (designStore?.clientSurface(for: appState.surfaceMode) ?? ClientSurface.of(mode: appState.surfaceMode, designTab: false)).offersIncognito
    }
    /// The Code tab before any workspace is open: the chat runtime serves it, so a chat made here would land in
    /// the chat folder. "New chat" opens the start page instead.
    private var hasNoCodeWorkspace: Bool {
        appState.surfaceMode == .code && MokunAppPaths.isChatWorkspace(runtimeManager.currentWorkspace)
    }

    var body: some View {
        VStack(spacing: 0) {
            navRows
            listBody
                .frame(maxHeight: .infinity, alignment: .top)
            // Pinned under the list (right above Settings), so it stays in reach however long the list grows.
            archiveRow
                .padding(.horizontal, 10)
                .padding(.vertical, 4)
        }
        .modifier(SessionDeleteAlertHost(viewModel: viewModel))
        .mokunAlert("New chat in a worktree", isPresented: $viewModel.showWorktreePrompt) {
            TextField("Branch name (optional)", text: $viewModel.worktreeBranchDraft)
            Button("Create") {
                viewModel.createSession(
                    apiService: apiService,
                    appState: appState,
                    worktreeBranch: viewModel.worktreeBranchDraft
                )
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("The chat works in a separate git worktree on a new branch, so its edits stay out of your checkout.")
        }
        .modifier(SessionWorktreeDiscardDialogs(model: viewModel.worktreeDiscard) {
            viewModel.scheduleLoadSessions(apiService: apiService, force: true)
        })
        .onReceive(NotificationCenter.default.publisher(for: .mokunCreateNewChat)) { _ in newChat() }
        .modifier(SessionListWiring(viewModel: viewModel))
        .onChange(of: chatProjects.allChatProjects, initial: true) { _, projects in
            if viewModel.treeKind == .chat { viewModel.projects = projects }
        }
        .onChange(of: recentProjects.projects.map(\.path), initial: true) { _, _ in refreshCodeWorkspaces() }
        .onChange(of: recentProjects.forgotten) { _, _ in refreshCodeWorkspaces() }
        .onChange(of: recentProjects.pinned) { _, _ in refreshCodeWorkspaces() }
        .onChange(of: recentProjects.order) { _, _ in refreshCodeWorkspaces() }
        .onChange(of: viewModel.sessions) { _, _ in refreshCodeWorkspaces() }
    }

    /// New chat row and ⌘N: a chat where the open one is (Code: the open workspace, it has no loose chats; with none
    /// open, the start page). Another folder is reached from a project row or the Projects header.
    private func newChat() {
        guard !hasNoCodeWorkspace else { return appState.showCodeStart() }
        viewModel.createSession(apiService: apiService, appState: appState)
    }

    // MARK: Nav rows

    /// New chat (Code: with its worktree button), Search, then the destination pages.
    private var navRows: some View {
        VStack(spacing: 2) {
            HStack(spacing: 6) {
                Button(action: newChat) {
                    NewChatRowLabel(trailingReserve: showsIncognito ? NewIncognitoChatButton.slotWidth : 0)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("New chat")
                .overlay(alignment: .trailing) {
                    if showsIncognito { NewIncognitoChatButton().padding(.trailing, 6) }
                }

                if appState.surfaceMode.capabilities.showsCodeTools, !hasNoCodeWorkspace {
                    worktreeButton
                }
            }
            .padding(.bottom, SidebarMetrics.primaryActionGap)
            SearchRowButton()
            if showsDestinations {
                ForEach(appState.chatDestinationRows) { destination in
                    let isActive = activeDestination == destination
                    Button {
                        appState.setChatDestination(destination)
                    } label: {
                        SidebarNavRow(title: LocalizedStringKey(destination.title), systemImage: destination.systemImage, isActive: isActive) {
                            destinationBadge(destination)
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(destination.title)
                    .accessibilityAddTraits(isActive ? .isSelected : [])
                }
            }
        }
        .padding(.horizontal, SidebarMetrics.navInset)
        .padding(.top, 12)
    }

    private var worktreeButton: some View {
        Button {
            viewModel.worktreeBranchDraft = ""
            viewModel.showWorktreePrompt = true
        } label: {
            Image(systemName: "arrow.triangle.branch")
                .accessibilityHidden(true)
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
                .frame(width: SidebarMetrics.navRowHeight, height: SidebarMetrics.navRowHeight)
                .contentShape(Rectangle())
        }
        .buttonStyle(MokunIconButtonStyle())
        .help("New chat in its own git worktree")
        .accessibilityLabel("New chat in worktree")
    }

    /// Runs waiting for the user plus unread results (Agents row).
    @ViewBuilder
    private func destinationBadge(_ destination: ChatDestination) -> some View {
        let badge = AgentsBadge.make(apiService.currentState?.agentsStatus)
        if destination == .agents, badge.count > 0 {
            let tint = badge.tone == .waiting ? MokunTheme.warning : MokunTheme.accent
            Text("\(badge.count)")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(tint)
                .padding(.horizontal, 6)
                .frame(minWidth: MokunControlSize.miniIcon, minHeight: MokunControlSize.miniIcon)
                .background(tint.opacity(MokunOpacity.tint), in: RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
                .accessibilityLabel(String(localized: "\(badge.count) waiting or unread"))
        }
    }

    // MARK: List

    @ViewBuilder
    private var listBody: some View {
        if viewModel.isLoading && viewModel.rows.isEmpty {
            MokunListSkeleton(rows: 7, rowHeight: SessionListMetrics.rowHeight)
                .padding(.horizontal, SidebarMetrics.edgeA)
                .padding(.top, SidebarMetrics.sectionGap)
        } else if let error = viewModel.loadError, viewModel.rows.isEmpty {
            listState(
                systemImage: "exclamationmark.triangle",
                title: "Couldn't load sessions",
                text: .verbatim(error),
                actionTitle: "Retry"
            ) {
                Task { await viewModel.loadSessions(apiService: apiService) }
            }
        } else if viewModel.treeKind == .code {
            ScrollView {
                CodeProjectTreeContent(viewModel: viewModel, isPageOpen: activeDestination != nil) { session, activity, open in
                    row(session, activity: activity, onOpen: open)
                }
            }
        } else {
            ScrollView {
                ChatProjectTreeContent(viewModel: viewModel, isChatPageOpen: activeDestination != nil, onNewChat: newChat) { session, move in
                    row(session, onMoveToProject: move)
                }
            }
        }
    }

    private func row(
        _ session: SessionSummary,
        activity: SessionActivity? = nil,
        onMoveToProject: (() -> Void)? = nil,
        onOpen: (() -> Void)? = nil
    ) -> some View {
        SessionListRow(
            session: session,
            isSelected: activeDestination == nil && appState.selectedSessionId == session.id,
            status: SessionRowStatus(activity ?? apiService.sessionActivity[session.id]),
            isDone: apiService.unseenCompletions.contains(session.id),
            isRenaming: viewModel.renamingId == session.id,
            renameText: $viewModel.renameText,
            onTap: onOpen ?? { viewModel.openSession(id: session.id, apiService: apiService, appState: appState) },
            onRenameCommit: { viewModel.commitRename(session, apiService: apiService, appState: appState) },
            onRenameCancel: { viewModel.renamingId = nil },
            onRenameStart: { viewModel.startRename(session) },
            onDelete: { viewModel.confirmDelete(session) },
            onTogglePin: {
                viewModel.setPinned(session, pinned: !session.isPinned, apiService: apiService, appState: appState)
            },
            onToggleArchive: {
                viewModel.setArchived(session, archived: true, apiService: apiService, appState: appState)
            },
            onMoveToProject: onMoveToProject,
            onMakeAgent: { viewModel.makeAgent(from: session, apiService: apiService, appState: appState) },
            onDiscardWorktree: { viewModel.worktreeDiscard.begin(session) }
        )
    }

    /// Archived chats and archived projects: the Archive page holds both.
    private var archivedTotal: Int { viewModel.archivedCount + appState.archivedProjectsShown(in: chatProjects).count }

    @ViewBuilder
    private var archiveRow: some View {
        if SessionListCatalog.showsArchiveRow(
            isConnected: apiService.isConnected,
            archivedCount: archivedTotal,
            isArchivePageOpen: activeDestination == .archive
        ) {
            ArchiveRowButton(isActive: activeDestination == .archive, count: archivedTotal) { appState.presentArchive() }
        }
    }

    /// Empty / error / no-results: the one panel empty state with its action,
    /// top-aligned in the sidebar column.
    private func listState(
        systemImage: String,
        title: LocalizedStringResource,
        text: LocalizedStringResource,
        actionTitle: LocalizedStringResource,
        action: @escaping () -> Void
    ) -> some View {
        VStack(spacing: 0) {
            MokunEmptyState(systemImage: systemImage, title: title, text: text)
            Button(actionTitle, action: action)
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12)
        .padding(.top, 20)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
