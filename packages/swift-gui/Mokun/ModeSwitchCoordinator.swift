import AppKit
import Foundation

enum ModeSwitchCoordinator {
    /// Latest-wins token of the chat project switch: an `openChatProject` reply
    /// that finds a newer switch under way must not apply its result.
    @MainActor private static var chatSwitchToken = 0
    /// The project of the `openChatProject` still under way. The runtime moves its focus there before
    /// the client hears of it, so `currentWorkspace` alone does not say what it serves.
    @MainActor private static var requestedChatProject: URL?
    /// Completions of repeated asks for `requestedChatProject`; they run once its reply is applied.
    @MainActor private static var repeatCompletions: [() -> Void] = []

    /// Whether `url` is what the switch under way already asks for. Such an ask leaves that switch
    /// the newest one, so its reply is still applied.
    nonisolated static func repeatsPendingSwitch(to url: URL, requested: URL?, servesChat: Bool) -> Bool {
        servesChat && RuntimeManager.sameFolder(requested, url)
    }

    /// Whether showing `url` still takes a switch: nothing serves it, or another project was asked for since.
    nonisolated static func needsChatSwitch(to url: URL, serving: Bool, requested: URL?) -> Bool {
        guard serving else { return true }
        guard let requested else { return false }
        return !RuntimeManager.sameFolder(requested, url)
    }

    /// `codeWorkspace`: the code folder to open (the Design tab's "Continue in
    /// Code" target) instead of the last one; a code runtime already serving it stays.
    @MainActor
    @discardableResult
    static func switchSurfaceMode(
        to mode: MokunSurfaceMode,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        recentProjects: RecentProjectsStore,
        chatProjects: ChatProjectStore,
        codeWorkspace: URL? = nil
    ) -> Bool {
        guard appState.surfaceMode != mode else { return true }

        switch mode {
        case .chat:
            if let current = runtimeManager.currentWorkspace, !MokunAppPaths.isChatWorkspace(current) {
                appState.rememberCodeWorkspace(current)
            }
            do {
                let chatWorkspace = try chatProjects.ensureActiveProjectRoot()
                launchChatWorkspace(
                    chatWorkspace,
                    appState: appState,
                    runtimeManager: runtimeManager,
                    chatProjects: chatProjects
                )
            } catch {
                runtimeManager.errorMessage = String(localized: "Could not prepare chat storage: \(error.localizedDescription)")
                return false
            }

        case .code:
            appState.dismissModal()
            if let codeWorkspace,
               !runtimeManager.isServingOrAttaching(codeWorkspace)
                || MokunAppPaths.isChatWorkspace(runtimeManager.currentWorkspace) {
                launchCodeWorkspace(
                    codeWorkspace,
                    appState: appState,
                    runtimeManager: runtimeManager,
                    recentProjects: recentProjects
                )
                return true
            }
            guard MokunAppPaths.isChatWorkspace(runtimeManager.currentWorkspace) else {
                appState.surfaceMode = .code
                return true
            }

            // No remembered folder: the tab opens on its start page, where the folder is chosen at the prompt box.
            guard let codeURL = rememberedCodeWorkspace(appState: appState, recentProjects: recentProjects) else {
                appState.surfaceMode = .code
                appState.showCodeStart()
                return true
            }
            launchCodeWorkspace(
                codeURL,
                appState: appState,
                runtimeManager: runtimeManager,
                recentProjects: recentProjects
            )
        }
        return true
    }

    /// The mode switch (Code / Chat / Design). Chat and Design share the chat
    /// runtime but each comes back to its own project (`ClientSurface.plan`);
    /// the Design preview shows only on the Design tab.
    @MainActor
    static func switchClientSurface(
        to surface: ClientSurface,
        design: DesignTabStore,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        recentProjects: RecentProjectsStore,
        chatProjects: ChatProjectStore,
        codeWorkspace: URL? = nil
    ) {
        let current = design.clientSurface(for: appState.surfaceMode)
        // Leaving the tab with an unsaved agent asks first; the same switch runs again after "Discard anyway".
        if current != surface, !appState.navigationGuard.proceed(or: {
            switchClientSurface(
                to: surface, design: design, appState: appState, runtimeManager: runtimeManager,
                recentProjects: recentProjects, chatProjects: chatProjects, codeWorkspace: codeWorkspace
            )
        }) { return }
        let plan = ClientSurface.plan(
            from: current,
            to: surface,
            openDesignProjectId: design.openProject(in: chatProjects.projects)?.id
        )
        if case .runtime = plan {} else { design.select(surface) }
        switch plan {
        case .stay:
            return
        case .openDesignProject(let id):
            guard let project = chatProjects.project(with: id) else { return }
            openChatProject(project, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects)
        case .chatTabProject:
            do {
                try launchActiveChatProject(appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects)
            } catch {
                runtimeManager.errorMessage = String(localized: "Could not prepare chat storage: \(error.localizedDescription)")
            }
        case .runtime(let mode):
            // A cancelled folder picker leaves the persisted tab where it was.
            if switchSurfaceMode(
                to: mode,
                appState: appState,
                runtimeManager: runtimeManager,
                recentProjects: recentProjects,
                chatProjects: chatProjects,
                codeWorkspace: codeWorkspace
            ) { design.select(surface) }
        }
    }

    /// File > Open Folder… and the sidebar's "Open folder…": choose a folder, then open it
    /// as the code workspace.
    @MainActor
    static func chooseAndLaunchCodeWorkspace(
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        recentProjects: RecentProjectsStore
    ) {
        guard let url = MokunFolderPicker.choose(
            message: String(localized: "Choose a project folder"),
            prompt: String(localized: "Open", comment: "Open panel confirm button")
        ) else { return }
        launchCodeWorkspace(url, appState: appState, runtimeManager: runtimeManager, recentProjects: recentProjects)
    }

    @MainActor
    static func launchCodeWorkspace(
        _ url: URL,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        recentProjects: RecentProjectsStore,
        stopCurrentRuntime: Bool = true,
        onComplete: (() -> Void)? = nil
    ) {
        // Every project switch passes the leave guard, whatever opened it (palette, recents, sidebar).
        guard appState.navigationGuard.proceed(or: {
            launchCodeWorkspace(
                url, appState: appState, runtimeManager: runtimeManager, recentProjects: recentProjects,
                stopCurrentRuntime: stopCurrentRuntime, onComplete: onComplete
            )
        }) else { return }
        Task {
            let started = await attachCodeWorkspace(
                url, appState: appState, runtimeManager: runtimeManager, recentProjects: recentProjects,
                stopCurrentRuntime: stopCurrentRuntime
            )
            if started {
                appState.leaveCodeStart()
                onComplete?()
            }
        }
    }

    /// The launch behind `launchCodeWorkspace`, past the leave guard: the Code tab shows `url`, its runtime
    /// attached (pooled: instantly) or started. A folder that is gone is dropped from the list and reported.
    /// False when it did not start.
    @MainActor
    @discardableResult
    static func attachCodeWorkspace(
        _ url: URL,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        recentProjects: RecentProjectsStore,
        stopCurrentRuntime: Bool = true
    ) async -> Bool {
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory), isDirectory.boolValue else {
            recentProjects.remove(path: url.path)
            if appState.lastCodeWorkspacePath == url.standardizedFileURL.path { appState.lastCodeWorkspacePath = nil }
            runtimeManager.errorMessage = String(localized: "The folder “\(url.lastPathComponent)” no longer exists.")
            return false
        }
        appState.surfaceMode = .code
        appState.dismissModal()
        appState.rememberCodeWorkspace(url)
        recentProjects.add(url)

        if stopCurrentRuntime {
            runtimeManager.stopForModeSwitch()
        }
        await runtimeManager.launch(workspace: url, mode: .code)
        return runtimeManager.state == .running
    }

    @MainActor
    static func launchChatProject(
        _ project: ChatProject,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        chatProjects: ChatProjectStore,
        stopCurrentRuntime: Bool = true,
        onComplete: (() -> Void)? = nil
    ) throws {
        guard appState.navigationGuard.proceed(or: {
            do {
                try launchChatProject(
                    project, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects,
                    stopCurrentRuntime: stopCurrentRuntime, onComplete: onComplete
                )
            } catch {
                runtimeManager.errorMessage = String(localized: "Could not open chat project: \(error.localizedDescription)")
            }
        }) else { return }
        try chatProjects.setActiveProject(project)
        Task { await chatProjects.markViewed(project.id) }
        launchChatWorkspace(
            project.rootURL,
            appState: appState,
            runtimeManager: runtimeManager,
            chatProjects: chatProjects,
            stopCurrentRuntime: stopCurrentRuntime,
            onComplete: onComplete
        )
    }

    /// Switch the Chat tab to `project` — its last chat, or a new one when it
    /// has none (the runtime's `openChatProject` picks). The sidebar switcher
    /// and the Projects page use the same transition.
    @MainActor
    static func switchChatProject(
        _ project: ChatProject,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        chatProjects: ChatProjectStore
    ) {
        do {
            try launchChatProject(
                project,
                appState: appState,
                runtimeManager: runtimeManager,
                chatProjects: chatProjects
            )
        } catch {
            runtimeManager.errorMessage = String(localized: "Could not open chat project: \(error.localizedDescription)")
        }
    }

    /// Run the chat runtime in `project`'s folder from any surface (the Design
    /// tab opening a design project). Reuses the runtime already serving it.
    @MainActor
    static func openChatProject(
        _ project: ChatProject,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        chatProjects: ChatProjectStore
    ) {
        if let current = runtimeManager.currentWorkspace, !MokunAppPaths.isChatWorkspace(current) {
            appState.rememberCodeWorkspace(current)
        }
        do {
            try launchChatProject(
                project,
                appState: appState,
                runtimeManager: runtimeManager,
                chatProjects: chatProjects
            )
        } catch {
            runtimeManager.errorMessage = String(localized: "Could not open the project: \(error.localizedDescription)")
        }
    }

    /// Deletes a chat project (the runtime removes its data, chats and memory links). The shared chat runtime
    /// keeps running for every other project: when this was the active one, the Chat tab moves on to the
    /// project the store falls back to by an IPC call, not a stop.
    @MainActor
    static func deleteChatProject(
        _ project: ChatProject,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        chatProjects: ChatProjectStore
    ) async {
        do {
            let wasActive = try await chatProjects.deleteProject(project)
            guard wasActive, let next = chatProjects.activeProject else { return }
            do {
                try launchChatProject(
                    next, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects
                )
            } catch {
                runtimeManager.errorMessage = String(localized: "Could not open chat project: \(error.localizedDescription)")
            }
        } catch {
            runtimeManager.errorMessage = String(localized: "Project deletion did not finish. Some data may already be removed; retry to finish. \(error.localizedDescription)")
        }
    }

    @MainActor
    static func launchActiveChatProject(
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        chatProjects: ChatProjectStore,
        landing: MokunSurfaceMode = .chat,
        stopCurrentRuntime: Bool = true,
        onComplete: (() -> Void)? = nil
    ) throws {
        let chatWorkspace = try chatProjects.ensureActiveProjectRoot()
        launchChatWorkspace(
            chatWorkspace,
            appState: appState,
            runtimeManager: runtimeManager,
            chatProjects: chatProjects,
            landing: landing,
            stopCurrentRuntime: stopCurrentRuntime,
            onComplete: onComplete
        )
    }

    /// The code workspace the Code tab opens on its own: the last one, else the newest recent one, that still
    /// exists. Nil when there is none — the tab then shows its start page; no dialog opens by itself.
    @MainActor
    static func rememberedCodeWorkspace(appState: MokunAppState, recentProjects: RecentProjectsStore) -> URL? {
        CodeStartModel.prefill(
            preferred: [appState.lastCodeWorkspacePath, recentProjects.projects.first?.path],
            isFolder: CodeStartModel.isFolder
        )
    }

    /// The Code tab's start page from the title screen or onboarding, where no runtime is up: the chat runtime
    /// starts underneath it (the start page needs one, not a folder).
    @MainActor
    static func openCodeStart(
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        chatProjects: ChatProjectStore,
        draft: String? = nil,
        stopCurrentRuntime: Bool = true,
        onComplete: (() -> Void)? = nil
    ) throws {
        try launchActiveChatProject(
            appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects,
            landing: .code, stopCurrentRuntime: stopCurrentRuntime, onComplete: onComplete
        )
        appState.showCodeStart(draft: draft)
    }

    /// Show chat project `url`. One chat runtime serves every chat project:
    /// while it runs, switching is an IPC call (`openChatProject`) — instant,
    /// no relaunch, a running chat of another project keeps going. Only a
    /// runtime that cannot (an older build, or none running yet) is (re)started.
    @MainActor
    private static func launchChatWorkspace(
        _ url: URL,
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        chatProjects: ChatProjectStore,
        landing: MokunSurfaceMode = .chat,
        stopCurrentRuntime: Bool = true,
        onComplete: (() -> Void)? = nil
    ) {
        appState.surfaceMode = landing
        appState.dismissModal()
        if repeatsPendingSwitch(
            to: url, requested: requestedChatProject, servesChat: runtimeManager.servesChatProjects
        ) {
            if let onComplete { repeatCompletions.append(onComplete) }
            return
        }
        chatSwitchToken += 1
        let token = chatSwitchToken

        guard needsChatSwitch(
            to: url, serving: runtimeManager.isServingOrAttaching(url), requested: requestedChatProject
        ) else {
            onComplete?()
            return
        }
        requestedChatProject = nil
        repeatCompletions = []

        let project = chatProjects.projects.first { RuntimeManager.sameFolder($0.rootURL, url) }
        if runtimeManager.servesChatProjects, let project, let api = chatProjects.runtimeAPI {
            requestedChatProject = url
            Task {
                do {
                    let sessionId = try await api.openChatProject(
                        id: project.id,
                        sessionId: nil
                    )
                    guard token == chatSwitchToken else { onComplete?(); return }
                    requestedChatProject = nil
                    runtimeManager.noteServedChatProject(url)
                    appState.selectedSessionId = sessionId
                } catch {
                    guard token == chatSwitchToken else { onComplete?(); return }
                    requestedChatProject = nil
                    NSLog("[ModeSwitch] openChatProject failed, relaunching: %@", String(describing: error))
                    if stopCurrentRuntime { runtimeManager.stopForModeSwitch() }
                    await runtimeManager.launch(workspace: url, mode: .chat)
                }
                onComplete?()
                // A newer switch during the relaunch cleared these; only its own are left.
                if token == chatSwitchToken {
                    let repeats = repeatCompletions
                    repeatCompletions = []
                    repeats.forEach { $0() }
                }
            }
            return
        }

        if stopCurrentRuntime {
            runtimeManager.stopForModeSwitch()
        }

        Task {
            await runtimeManager.launch(workspace: url, mode: .chat)
            await MainActor.run { onComplete?() }
        }
    }
}
