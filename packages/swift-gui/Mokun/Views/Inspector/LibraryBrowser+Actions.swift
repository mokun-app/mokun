import MokunGUIKit
import SwiftUI
import AppKit

extension LibraryBrowser {
    // MARK: Actions

    func pickFiles() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = true
        panel.message = String(localized: "Choose files or folders to copy into this project")
        panel.prompt = String(localized: "Add", comment: "Open panel confirm button")
        guard panel.runModal() == .OK else { return }
        add(panel.urls)
    }

    /// One runtime call per file, in turn; what it refuses is one line, and the list re-reads on its own.
    func add(_ urls: [URL]) {
        guard let projectId = addsToProject, !urls.isEmpty else { return }
        Task {
            let outcome = await store.add(urls, toProject: projectId)
            if let line = outcome.refusalLine {
                appState.showToast(line, isError: true)
            } else if outcome.addedCount > 0 {
                appState.showToast(String(localized: "Added to the project."), isError: false)
            }
        }
    }

    func canvasAction(for entry: ProjectArtifactEntry) -> (() -> Void)? {
        CanvasRenderer.canOpen(path: entry.file.absolutePath) ? { open(entry) } : nil
    }

    func chatAction(for entry: ProjectArtifactEntry) -> (() -> Void)? {
        guard let sessionId = entry.chatSessionId else { return nil }
        return { goToChat(sessionId, projectId: entry.projectId) }
    }

    func keepAction(for entry: ProjectArtifactEntry) -> ArtifactKeepAction? {
        let busy = store.pendingActionRef != nil
        if entry.isKept {
            let canDelete = removalSessionId(for: entry) != nil
            return ArtifactKeepAction(kind: .delete, target: target(of: entry), isEnabled: !busy && canDelete) { pendingDeletion = entry }
        }
        guard entry.sessionId != nil, entry.inspectorArtifact.canKeep else { return nil }
        return ArtifactKeepAction(kind: .keep, target: target(of: entry), isEnabled: !busy) { keep(entry) }
    }

    func target(of entry: ProjectArtifactEntry) -> FileSaveTarget {
        FileSaveTarget(project: chatProjects.project(with: entry.projectId))
    }

    func contextAction(for entry: ProjectArtifactEntry) -> ArtifactContextAction? {
        let busy = store.pendingActionRef != nil
        if entry.isInContext { return ArtifactContextAction(kind: .remove, isEnabled: !busy) { setContext(entry, false) } }
        if entry.isKept { return ArtifactContextAction(kind: .add, isEnabled: !busy) { setContext(entry, true) } }
        guard entry.sessionId != nil, entry.file.isFromChat, entry.inspectorArtifact.canKeep else { return nil }
        return ArtifactContextAction(kind: .keepAndAdd, isEnabled: !busy) { keepAndAddToContext(entry) }
    }

    func removalSessionId(for entry: ProjectArtifactEntry) -> String? {
        LibraryCatalog.removalSessionId(
            for: entry,
            in: store.entries,
            displayedSessionId: apiService.displayedSessionId,
            displayedProjectId: chatProjects.activeProject?.id
        )
    }

    /// Canvas files open beside the displayed chat (the page gives way to it); others in their app.
    func open(_ entry: ProjectArtifactEntry) {
        let path = entry.file.absolutePath
        if CanvasRenderer.canOpen(path: path), let sessionId = apiService.displayedSessionId {
            appState.navigationGuard.run {
                canvasStore.open(path: path, sessionId: sessionId)
                appState.showChat()
            }
        } else if !NSWorkspace.shared.open(URL(fileURLWithPath: path)) {
            appState.showToast(String(localized: "Couldn't open \(entry.fileName)"), isError: true)
        }
    }

    /// The sidebar's chat focus; a chat of another project opens that project first.
    func goToChat(_ sessionId: String, projectId: String) {
        guard projectId != chatProjects.activeProject?.id, let project = chatProjects.project(with: projectId) else {
            SessionListViewModel.focusSession(id: sessionId, apiService: apiService, appState: appState)
            return
        }
        appState.navigationGuard.run {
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
                runtimeManager.errorMessage = String(localized: "Could not open chat project: \(error.localizedDescription)")
            }
        }
    }

    func keep(_ entry: ProjectArtifactEntry) {
        Task {
            if let error = await store.keep(entry) {
                appState.showToast(error, isError: true)
            } else {
                appState.showToast(target(of: entry).savedToast, isError: false)
            }
        }
    }

    func setContext(_ entry: ProjectArtifactEntry, _ value: Bool) {
        Task {
            let error = value ? await store.setInContext(entry, true) : await store.removeFromContext(entry)
            await finishContextChange(
                error, success: value ? String(localized: "Added to context.") : String(localized: "Removed from context.")
            )
        }
    }

    func keepAndAddToContext(_ entry: ProjectArtifactEntry) {
        Task { await finishContextChange(await store.keepAndAddToContext(entry), success: String(localized: "Saved and added to context.")) }
    }

    /// The project record's document rows follow a context change; the composer and the home's counts read them.
    func finishContextChange(_ error: String?, success: String) async {
        appState.showToast(error ?? success, isError: error != nil)
        await chatProjects.refresh()
    }

    func delete(_ entry: ProjectArtifactEntry) {
        let sessionId = removalSessionId(for: entry)
        pendingDeletion = nil
        Task {
            if let error = await store.delete(entry, sessionId: sessionId) {
                appState.showToast(error, isError: true)
                return
            }
            await chatProjects.refresh()
            guard let deletedId = store.lastDeletedId else { return }
            appState.showToast(
                String(localized: "Deleted “\(entry.fileName)”"), isError: false, actionTitle: String(localized: "Undo")
            ) { undoDelete(deletedId: deletedId, projectId: entry.projectId) }
        }
    }

    func undoDelete(deletedId: String, projectId: String) {
        Task { report(await store.undoDelete(deletedId: deletedId, projectId: projectId)) }
    }

    func restore(_ file: DeletedProjectFile) {
        Task { report(await store.restore(file)) }
    }

    func report(_ outcome: LibraryRestoreOutcome) {
        if let error = outcome.error {
            appState.showToast(error, isError: true)
        } else if outcome.renamed, let name = outcome.restoredName {
            appState.showToast(String(localized: "Restored as “\(name)” — the old name was taken."), isError: false)
        } else {
            appState.showToast(String(localized: "Restored."), isError: false)
        }
        Task { await chatProjects.refresh() }
    }

    func purge(_ file: DeletedProjectFile) {
        pendingPurge = nil
        Task {
            if let error = await store.purge(file) { appState.showToast(error, isError: true) }
        }
    }
}
