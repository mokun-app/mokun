import SwiftUI

extension ChatHitRouter {
    /// The way back from a copied page (`ProvenanceLink`): a chat page opens its chat with the page in the
    /// Canvas, a design opens in the Design tab, an app's page opens in the Code tab on that folder with
    /// the page in the Canvas, the library opens the Library page. Navigation only: a copy never follows
    /// its source.
    func follow(_ route: ArtifactProvenance.Route, canvasStore: ChatCanvasStore) {
        switch route {
        case let .chat(projectId, sessionId, page):
            if let page, let project = chatProjects.project(with: projectId),
               let root = ChatFileRoots(projectRoot: project.rootPath, sessionId: sessionId).sessionRoot {
                canvasStore.open(path: URL(fileURLWithPath: root).appendingPathComponent(page).path, sessionId: sessionId)
            }
            openChat(sessionId: sessionId, projectId: projectId)
        case let .design(projectId):
            openProject(id: projectId)
        case let .workspace(path, file):
            openWorkspace(URL(fileURLWithPath: path), file: file, canvasStore: canvasStore)
        case .library:
            showChatTab()
            appState.presentLibrary()
        }
    }

    /// The Code tab on `folder`, with `file` (a path inside it) pinned in the Canvas once its chat is up.
    private func openWorkspace(_ folder: URL, file: String?, canvasStore: ChatCanvasStore) {
        let page = file.map { folder.appendingPathComponent($0).path }
        let onComplete: () -> Void = { [apiService] in
            guard let page, let sessionId = apiService.displayedSessionId else { return }
            canvasStore.open(path: page, sessionId: sessionId)
        }
        // Already serving that folder in the Code tab: nothing to relaunch.
        if appState.surfaceMode == .code, apiService.scope?.workspaceRoot == folder.standardizedFileURL.path {
            onComplete()
            return
        }
        designStore?.select(.code)
        ModeSwitchCoordinator.launchCodeWorkspace(
            folder, appState: appState, runtimeManager: runtimeManager, recentProjects: recentProjects,
            onComplete: onComplete
        )
    }
}
