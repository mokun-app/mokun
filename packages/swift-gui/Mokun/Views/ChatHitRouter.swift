import SwiftUI

/// The one "show this chat / project" routing: the ⌘K palette's hits and the
/// Archive page's rows go through it, never through a copy.
@MainActor
struct ChatHitRouter {
    let appState: MokunAppState
    let apiService: MokunAPIService
    let runtimeManager: RuntimeManager
    let recentProjects: RecentProjectsStore
    let chatProjects: ChatProjectStore
    let designStore: DesignTabStore?

    /// The Chat tab is on screen (not Code, not Design).
    var inChatTab: Bool {
        (designStore?.clientSurface(for: appState.surfaceMode) ?? ClientSurface.of(mode: appState.surfaceMode, designTab: false)) == .chat
    }

    /// The chat project (Chat tab), open design (Design tab) or workspace folder (Code tab) whose
    /// chats the runtime lists; nil without a served workspace.
    var workspaceName: String? {
        guard let root = apiService.scope?.workspaceRoot, !root.isEmpty else { return nil }
        switch designStore?.clientSurface(for: appState.surfaceMode) ?? ClientSurface.of(mode: appState.surfaceMode, designTab: false) {
        case .design: return designStore?.openProject(in: chatProjects.projects)?.name
        case .chat: return chatProjects.activeProject?.name ?? "Mokun Chat"
        default: return URL(fileURLWithPath: root).lastPathComponent
        }
    }

    /// A project's home, Library and Archive are Chat tab pages: switch there first (the mode switcher's path).
    func showChatTab() {
        appState.dismissModal()
        guard !inChatTab else { return }
        if let designStore {
            ModeSwitchCoordinator.switchClientSurface(
                to: .chat,
                design: designStore,
                appState: appState,
                runtimeManager: runtimeManager,
                recentProjects: recentProjects,
                chatProjects: chatProjects
            )
        } else {
            ModeSwitchCoordinator.switchSurfaceMode(
                to: .chat,
                appState: appState,
                runtimeManager: runtimeManager,
                recentProjects: recentProjects,
                chatProjects: chatProjects
            )
        }
    }

    /// A chat this runtime lists is focused in place; a chat of another chat
    /// project opens that project first (the Library page's "Go to chat"). It opens at `messageId`, else at its end.
    func openChat(sessionId: String, projectId: String?, messageId: String? = nil) {
        if let messageId { appState.highlightMessage(messageId, inSession: sessionId) }
        guard let projectId,
              !(inChatTab && projectId == chatProjects.activeProject?.id) else {
            SessionListViewModel.focusSession(id: sessionId, apiService: apiService, appState: appState)
            return
        }
        guard let project = chatProjects.project(with: projectId) else {
            appState.showToast(String(localized: "That chat's project is no longer available."), isError: true)
            return
        }
        if project.design != nil {
            openDesignProject(project)
            return
        }
        if project.isArchived {
            appState.presentArchive()
            return
        }
        appState.navigationGuard.run {
            designStore?.select(.chat)
            appState.showChat()
            do {
                try ModeSwitchCoordinator.launchChatProject(
                    project,
                    appState: appState,
                    runtimeManager: runtimeManager,
                    chatProjects: chatProjects,
                    onComplete: { [apiService, appState] in
                        SessionListViewModel.focusSession(id: sessionId, apiService: apiService, appState: appState)
                    }
                )
            } catch {
                runtimeManager.errorMessage = "Could not open chat project: \(error.localizedDescription)"
            }
        }
    }

    /// A project hit: a chat project opens its home (the shared Mokun Chat space, which has none, its chat); a design
    /// project opens in the Design tab.
    func openProject(id: String) {
        guard let project = chatProjects.project(with: id) else { return }
        if project.design != nil {
            openDesignProject(project)
            return
        }
        if project.isArchived {
            appState.presentArchive()
            return
        }
        guard project.isSharedChatSpace else {
            showChatTab()
            ProjectHomeNavigation.open(project, appState: appState)
            return
        }
        appState.navigationGuard.run {
            designStore?.select(.chat)
            appState.showChat()
            guard project.id != chatProjects.activeProject?.id || appState.surfaceMode != .chat else { return }
            ModeSwitchCoordinator.switchChatProject(
                project,
                appState: appState,
                runtimeManager: runtimeManager,
                chatProjects: chatProjects
            )
        }
    }

    private func openDesignProject(_ project: ChatProject) {
        guard let designStore else { return }
        appState.navigationGuard.run {
            designStore.select(.design)
            designStore.openDesignProject(project, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects)
        }
    }
}
