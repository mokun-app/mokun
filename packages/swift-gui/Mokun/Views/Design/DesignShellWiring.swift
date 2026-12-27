import MokunGUIKit
import SwiftUI

/// Connects the Design tab's store to the shell (kept out of `ContentView`):
/// catalog and covers while the Design tab shows, the preview list on every file
/// change, and what the native preview shows — the selected page, or the
/// earlier version History shows, reloaded on every write (the documented S4
/// exception: the preview is the tab's content, not a produced result).
struct DesignShellWiring: ViewModifier {
    let store: DesignTabStore
    let apiService: MokunAPIService
    let appState: MokunAppState
    let chatProjects: ChatProjectStore
    let runtimeManager: RuntimeManager
    @Environment(RecentProjectsStore.self) private var recentProjects
    @Environment(ChatCanvasStore.self) private var canvasStore

    private struct CatalogKey: Equatable {
        let designTab: Bool
        let connected: Bool
        let workspaceRoot: String?
    }

    private struct CoverKey: Equatable {
        let due: Bool
        let connected: Bool
        let projects: [String]
        /// A written page does not touch the project record: the served
        /// project's file revision asks again (only for that project).
        let servedRoot: String?
        let filesRevision: Int
    }

    private struct PreviewKey: Equatable {
        let open: Bool
        let connected: Bool
        let servesProject: Bool
        let sessionId: String?
        let filesRevision: Int
    }


    /// The open design project's folder against the folder the runtime serves.
    private struct ServeKey: Equatable {
        let projectRoot: String?
        let served: String?
        let connected: Bool
    }

    /// What decides the page agent's sticky edit mode and which panel content survives.
    private struct SelectionKey: Equatable {
        let wants: Bool
        let picked: Bool
    }

    private struct CommentTarget: Equatable {
        let sessionId: String?
        let path: String?
        let modifiedAt: Double?
    }

    private var connected: Bool { apiService.isConnected }
    private var hasUserMessage: Bool { apiService.transcriptFacts.hasUserMessage }
    private var sessionId: String? { apiService.displayedSessionId }
    private var previewOpen: Bool {
        store.isPreviewOpen(mode: appState.surfaceMode, projects: chatProjects.projects)
    }

    private var catalogKey: CatalogKey {
        CatalogKey(designTab: store.designTab, connected: connected, workspaceRoot: apiService.scope?.workspaceRoot)
    }

    private var coverKey: CoverKey {
        CoverKey(
            // The sidebar tree shows every design's cover, open design or not.
            due: store.clientSurface(for: appState.surfaceMode) == .design,
            connected: connected,
            projects: DesignTabStore.designProjects(chatProjects.projects).map { "\($0.id):\($0.updatedAt)" },
            servedRoot: apiService.scope?.workspaceRoot,
            filesRevision: apiService.workspace.filesRevision
        )
    }

    /// The connected runtime serves the open project's folder (not the one a switch left behind).
    private var servesProject: Bool {
        guard let project = store.openProject(in: chatProjects.projects) else { return false }
        return DesignTabStore.isServing(workspaceRoot: apiService.scope?.workspaceRoot, projectRoot: project.rootPath)
    }

    private var previewKey: PreviewKey {
        PreviewKey(
            open: previewOpen,
            connected: connected,
            servesProject: servesProject,
            sessionId: sessionId,
            filesRevision: apiService.workspace.filesRevision
        )
    }

    /// `draft` when the preview would show it: the page being drafted is the shown one, or the preview follows the newest.
    private func gated(_ draft: DesignDraftStep?) -> DesignDraftStep? {
        guard previewOpen, connected, servesProject else { return nil }
        let selected = store.selectedPage.map { (sessionId: $0.sessionId.isEmpty ? (sessionId ?? "") : $0.sessionId, ref: $0.ref) }
        return DesignDraftPreview.shown(
            draft,
            selected: selected,
            displayedChat: sessionId,
            followNewest: store.followNewest,
            viewingEarlier: store.versions.isViewingEarlier
        )
    }

    /// The draft of the page the model is writing, while the preview shows it.
    private var shownDraft: DesignDraftStep? {
        gated(DesignDraftPreview.current(
            in: apiService.liveTurn.presentation?.steps, children: apiService.childDrafts, preferring: store.selectedPage?.ref
        ))
    }

    /// The draft the preview would show if it rendered anything yet: its source stands in for the page.
    private var pendingDraft: DesignDraftStep? {
        gated(DesignDraftPreview.pending(in: apiService.liveTurn.presentation?.steps, children: apiService.childDrafts))
    }

    /// The streamed source to follow: the chat's pending draft.
    private var sourceWant: DesignDraftSourceFeed.Want? {
        guard let draft = pendingDraft, let chat = sessionId, !chat.isEmpty else { return nil }
        return DesignDraftSourceFeed.Want(sessionId: chat, ref: draft.ref, chars: draft.chars)
    }

    /// The page (or its earlier version) the preview shows; a new write, a
    /// version switch or a restarted runtime loads it again. A page still
    /// being written shows its draft, reloaded per revision.
    private var previewTarget: DesignPreviewTarget? {
        guard previewOpen, connected else { return nil }
        let runtimeInstance = apiService.scope?.runtimeInstanceId
        if let draft = shownDraft, let chat = sessionId, !chat.isEmpty {
            let page = store.selectedPage.flatMap { $0.ref == draft.ref ? $0 : nil }
            return DesignPreviewTarget(
                sessionId: chat, ref: draft.ref, version: nil, modifiedAt: page?.modifiedAt ?? 0,
                runtimeInstance: runtimeInstance, draftRevision: draft.revision
            )
        }
        if let held = DesignDraftPreview.settled(
            store.finishedDraft, listed: store.selectedPage != nil, turnRunning: apiService.chromeState?.generating == true
        ), let chat = sessionId, !chat.isEmpty {
            return DesignPreviewTarget(sessionId: chat, ref: held.ref, version: nil, modifiedAt: 0, runtimeInstance: runtimeInstance)
        }
        guard let page = store.selectedPage else { return nil }
        let chat = page.sessionId.isEmpty ? sessionId : page.sessionId
        guard let chat, !chat.isEmpty else { return nil }
        return DesignPreviewTarget(
            sessionId: chat,
            ref: page.ref,
            version: store.versions.shownRunId,
            modifiedAt: page.modifiedAt,
            runtimeInstance: runtimeInstance
        )
    }

    private var serveKey: ServeKey {
        ServeKey(
            projectRoot: previewOpen ? store.openProject(in: chatProjects.projects)?.rootPath : nil,
            served: runtimeManager.currentWorkspace?.path,
            connected: connected
        )
    }

    /// Pins and Edit belong to the page the preview shows (a link may have
    /// opened another); a draft is no page yet.
    private var commentTarget: CommentTarget {
        if previewOpen && connected && !store.isDrafting {
            return CommentTarget(
                sessionId: store.shownPage?.sessionId,
                path: store.shownPage?.ref,
                modifiedAt: store.shownPage?.modifiedAt
            )
        }
        // Edit / Fine-tune drafts not written yet stay on their page through a pause of the preview (a
        // reconnect, a draft stream) until the flush has written them.
        if store.edits.hasChanges, let page = store.edits.page {
            return CommentTarget(sessionId: page.sessionId, path: page.ref, modifiedAt: store.shownPage?.modifiedAt)
        }
        return CommentTarget(sessionId: nil, path: nil, modifiedAt: nil)
    }

    func body(content: Content) -> some View {
        content
            .environment(store)
            .modifier(DesignImportWiring(store: store, apiService: apiService, appState: appState))
            .onAppear {
                store.client = apiService
                weak let service = apiService
                store.moments.live = { service?.displayedSessionId }
            }
            .task(id: catalogKey) {
                if catalogKey.designTab && catalogKey.connected { await store.loadPack() }
            }
            .onChange(of: coverKey, initial: true) { _, key in
                if key.due && key.connected {
                    store.loadCovers(for: chatProjects.projects, servedRoot: key.servedRoot, filesRevision: key.filesRevision)
                }
            }
            .onChange(of: previewKey, initial: true) { _, key in
                if key.open && key.connected {
                    store.refreshPreviews(sessionId: key.sessionId, servesProject: key.servesProject)
                }
            }
            .onChange(of: previewTarget, initial: true) { _, target in
                store.preview.show(target)
            }
            .onChange(of: SelectionKey(wants: store.wantsSelection, picked: store.select.picked != nil), initial: true) { _, _ in
                store.syncSelection()
            }
            .onChange(of: sourceWant, initial: true) { _, want in
                store.followDraftSource(want) { await apiService.designDraftSource(sessionId: $0.sessionId, ref: $0.ref) }
            }
            .onChange(of: shownDraft, initial: true) { _, draft in
                if let draft { store.finishedDraft = draft }
            }
            .onChange(of: apiService.chromeState?.generating == true) { _, running in
                if running { store.finishedDraft = nil }
            }
            // Comment writes anywhere (this client, another, the agent) bump the files revision.
            .onChange(of: apiService.workspace.filesRevision) { _, _ in
                if previewOpen { store.comments.refresh() }
            }
            // Comment pins belong to the shown page.
            .onChange(of: commentTarget, initial: true) { previous, target in
                store.comments.setTarget(sessionId: target.sessionId, path: target.path)
                store.edits.setPage(sessionId: target.sessionId, ref: target.path)
                store.versions.setPage(store.selectedPage)
                // Undo and redo step the shown page, read again after each write of it.
                store.history.setTarget(sessionId: target.sessionId, ref: target.path, modifiedAt: target.modifiedAt)
                // A card belongs to the page it was picked on.
                if previous.path != target.path || previous.sessionId != target.sessionId {
                    store.select.close()
                    if target.path != nil { store.select.setPageMode(.edit) }
                    store.quickEdit.reset()
                    store.direct.reset()
                }
            }
            // The chat starting or stopping decides whether a step may write the page.
            .onChange(of: apiService.chromeState?.generating == true) { _, _ in
                store.history.reload()
            }
            // A turn a sentence or notes went on as: its tags and cards end with it.
            .onChange(of: apiService.chromeState?.generating == true, initial: true) { _, running in
                store.turnRunning(running)
            }
            // The runtime sent the brief: the chat shows the real message.
            .onChange(of: hasUserMessage && servesProject, initial: true) { _, has in
                if has { store.briefDelivered(projectId: store.openProjectId) }
            }
            // A relaunch starts the Chat tab's project; the Design tab's open project brings its own back.
            .onChange(of: serveKey, initial: true) { _, key in
                guard DesignTabStore.needsServing(projectRoot: key.projectRoot, served: key.served, connected: key.connected),
                      let project = store.openProject(in: chatProjects.projects) else { return }
                ModeSwitchCoordinator.openChatProject(
                    project, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects
                )
            }
            // "Have it built as an app": which code folder builds the design.
            .mokunSheet(item: Binding(get: { store.handoffPicker }, set: { if $0 == nil { store.closeHandoffPicker() } })) { _ in
                DesignHandoffPickerSheet(store: store) { target in
                    store.confirmContinueInCode(
                        target: target, appState: appState,
                        runtimeManager: runtimeManager, recentProjects: recentProjects, chatProjects: chatProjects
                    )
                }
            }
            // "In a chat project": a copy in that project's library.
            .mokunSheet(item: Binding(get: { store.handoff }, set: { store.handoff = $0 })) { model in
                DesignHandoffSheet(
                    model: model,
                    api: apiService,
                    onOpenProject: openHandedOffProject,
                    onClose: { store.handoff = nil }
                )
            }
            .onDisappear { store.cancelPendingWork() }
    }

    /// "Show page" of a finished copy: the chat project in the Chat tab with the copy's
    /// first page open in the Canvas of the chat that comes forward (the Library's route:
    /// the page's file in the project's library, pinned to a chat). Without a page ref the
    /// project alone ("Open project").
    private func openHandedOffProject(_ project: ChatProject, pageRef: String?) {
        store.handoff = nil
        appState.navigationGuard.run {
            store.select(.chat)
            appState.showChat()
            do {
                try ModeSwitchCoordinator.launchChatProject(
                    project, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects,
                    onComplete: { [apiService, appState, canvasStore] in
                        guard let pageRef else { return }
                        let page = project.rootURL.appendingPathComponent(pageRef).path
                        canvasStore.open(path: page, sessionId: appState.selectedSessionId ?? apiService.displayedSessionId)
                    }
                )
            } catch {
                runtimeManager.errorMessage = String(localized: "Could not open chat project: \(error.localizedDescription)")
            }
        }
    }
}

extension DesignTabStore {
    /// Opens the "In a chat project" sheet of `design`; the chat project it came from is preselected.
    func beginAddToChatProject(_ design: ChatProject, chatProjects: ChatProjectStore) {
        handoff = DesignHandoffModel(design: design, projects: chatProjects.projects, activeProjectId: chatProjects.activeProject?.id)
    }

    /// Opens a design project: its preview here, its folder in the chat runtime
    /// (overview cards and the sidebar alike).
    func openDesignProject(
        _ project: ChatProject,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        chatProjects: ChatProjectStore
    ) {
        open(project.id)
        // Opening it in the chat runtime stamps it viewed.
        ModeSwitchCoordinator.openChatProject(
            project,
            appState: appState,
            runtimeManager: runtimeManager,
            chatProjects: chatProjects
        )
    }

    /// "Have it built as an app": asks which code folder builds the design. The
    /// folder the Code tab opens now leads (the runtime's while it is a code
    /// runtime, else the one the Code tab remembers).
    func beginContinueInCode(
        _ project: ChatProject,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        recentProjects: RecentProjectsStore
    ) {
        let served = runtimeManager.currentWorkspace
        let current = served.flatMap { MokunAppPaths.isChatWorkspace($0) ? nil : $0.path } ?? appState.lastCodeWorkspacePath
        openHandoffPicker(
            projectId: project.id, recents: recentProjects.projects, currentCodePath: current
        )
    }

    /// The chosen folder: the runtime writes the hand-off into it, then the Code
    /// tab opens on it with the prompt in the composer — no clipboard. A refusal
    /// keeps the picker open with the reason.
    func confirmContinueInCode(
        target: URL,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        recentProjects: RecentProjectsStore,
        chatProjects: ChatProjectStore
    ) {
        guard let picker = handoffPicker else { return }
        Task {
            guard await prepareHandoff(projectId: picker.projectId, target: target) != nil else { return }
            handoffPicker = nil
            ModeSwitchCoordinator.switchClientSurface(
                to: .code,
                design: self,
                appState: appState,
                runtimeManager: runtimeManager,
                recentProjects: recentProjects,
                chatProjects: chatProjects,
                codeWorkspace: target
            )
        }
    }

    /// Starts at the width the resolver gave the preview, so a first drag never jumps.
    func previewWidthBinding(_ split: ShellCompanionLayout) -> Binding<Double> {
        Binding(
            get: { self.previewWidth ?? Double(split.companionWidth) },
            set: { self.setPreviewWidth($0) }
        )
    }
}
