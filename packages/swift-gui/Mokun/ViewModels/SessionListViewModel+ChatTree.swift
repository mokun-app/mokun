import Foundation

/// The sidebar trees: rebuilt from every project's (workspace's) rows, and the active chat project that follows the open chat.
extension SessionListViewModel {
    func recomputeTree(apiService: MokunAPIService) {
        SessionTiming.mark("list.recompute") {
            var inputs = catalogInputs(apiService: apiService)
            // An incognito chat is never saved and never part of the tree; the sidebar shows it on its own row.
            if apiService.scope?.incognito == true { inputs.liveHasRealContent = false }
            let live = SessionListCatalog.liveAdjusted(sessions, inputs: inputs)
            if live != rows { rows = live }
            if treeKind == .code {
                // The Archive page lists the attached workspace's chats only.
                let archived = SessionListCatalog.archivedCount(sessions, inputs: inputs)
                if archived != archivedCount { archivedCount = archived }
                let next = CodeWorkspaceTree.build(workspaces: codeWorkspaces, sessions: live)
                if next != codeTree { codeTree = next }
                return
            }
            let archived = sessions.filter(\.isArchived).count
            if archived != archivedCount { archivedCount = archived }
            let next = ChatProjectTree.build(sessions: live, projects: projects)
            if next != tree { tree = next }
        }
    }

    /// The Chat tab's project is the open chat's: a chat of another project opens by focus, so everything
    /// that reads the active project (settings, Library, project settings) follows it. The runtime
    /// manager is told too, or opening that project from the Projects page would read as already shown.
    func followOpenChat(inProject projectId: String?, chatProjects: ChatProjectStore, runtimeManager: RuntimeManager) {
        guard let projectId, projectId != chatProjects.activeProjectId,
              let project = chatProjects.project(with: projectId), project.design == nil else { return }
        do {
            try chatProjects.setActiveProject(project)
        } catch {
            NSLog("[SessionList] could not follow the open chat's project: %@", String(describing: error))
            return
        }
        runtimeManager.noteServedChatProject(project.rootURL)
        Task { await chatProjects.markViewed(project.id) }
    }

    /// The row as the list shows it once the runtime moved the chat, then the authoritative refresh.
    func applyMove(of session: SessionSummary, to project: ChatProject, root: String, apiService: MokunAPIService) {
        if let index = sessions.firstIndex(where: { $0.id == session.id }) {
            sessions[index] = sessions[index].moved(to: project, root: root)
        }
        scheduleLoadSessions(apiService: apiService, force: true)
    }
}
