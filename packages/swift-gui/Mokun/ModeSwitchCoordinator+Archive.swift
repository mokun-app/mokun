import Foundation

extension ModeSwitchCoordinator {
    /// Archives `project` and, when its home or one of its chats is open, returns the window to the shared Mokun Chat
    /// (`ChatProjectArchiveTarget`). The runtime's refusal comes back as a toast; a success offers "Undo", which
    /// brings the project back without reopening it.
    @MainActor
    static func archiveChatProject(
        _ project: ChatProject,
        openChatProjectId: String?,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        chatProjects: ChatProjectStore
    ) async {
        let target = ChatProjectArchiveTarget.after(
            archiving: project.id,
            activeProjectId: chatProjects.activeProjectId,
            openHomeId: appState.visibleProjectHomeId(designTab: false),
            openChatProjectId: openChatProjectId
        )
        do {
            try await chatProjects.archiveProject(project)
        } catch {
            appState.showToast(error.localizedDescription, isError: true)
            return
        }
        if target == .sharedChat {
            appState.showChat()
            if let next = chatProjects.activeProject {
                do {
                    try launchChatProject(next, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects)
                } catch {
                    runtimeManager.errorMessage = String(localized: "Could not open chat project: \(error.localizedDescription)")
                }
            }
        }
        appState.showToast(
            String(localized: "Archived “\(project.name)”"), isError: false, actionTitle: String(localized: "Undo")
        ) {
            restoreArchivedChatProject(project, appState: appState, chatProjects: chatProjects)
        }
    }

    /// Brings an archived project back to the lists.
    @MainActor
    static func restoreArchivedChatProject(_ project: ChatProject, appState: MokunAppState, chatProjects: ChatProjectStore) {
        Task {
            do {
                try await chatProjects.restoreArchivedProject(project)
            } catch {
                appState.showToast(error.localizedDescription, isError: true)
            }
        }
    }
}
