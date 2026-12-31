import AppKit
import MokunGUIKit
import SwiftUI

// MARK: - Search palette (⌘K)
// Global search over chats, chat projects and artifacts (runtime
// `searchEverything`, ranked and capped there) plus the app's own commands,
// automations and settings. The host overlays the whole window like
// `WorkspaceQuickOpenHost`; the card is `GlobalSearchPalette`.
// Tauri twin: `app/use-search-palette.tsx` + `features/search/search-palette-model.ts`.

extension Notification.Name {
    /// Opens (or closes) the search palette; the object is the `GlobalSearchScope` or the tab to open on (none = everywhere).
    /// Posted by ⌘K, ⌘⇧F, the Chat menu, the sidebar's Search row and the Archive page.
    static let mokunSearchEverything = Notification.Name("mokunSearchEverything")
}

/// Hosts the ⌘K palette over the whole window (every tab) and routes a pick to
/// the existing owners: chat focus (`ChatHitRouter`), project switch, the
/// Library's Canvas open, the Chat tab pages, Settings and Customize, the
/// Automations page and its start path, a new chat.
struct GlobalSearchHost: View {
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recentProjects
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(ChatCanvasStore.self) private var canvasStore
    @Environment(WorkspaceEditorStore.self) private var editorStore
    @Environment(DesignTabStore.self) private var designStore: DesignTabStore?
    @Environment(AgentsBackgroundModel.self) private var background: AgentsBackgroundModel?

    @State private var kind = GlobalSearchKindFilter.all

    private var router: ChatHitRouter {
        ChatHitRouter(
            appState: appState,
            apiService: apiService,
            runtimeManager: runtimeManager,
            recentProjects: recentProjects,
            chatProjects: chatProjects,
            designStore: designStore
        )
    }

    private var hasCodeProject: Bool {
        appState.surfaceMode == .code && !MokunAppPaths.isChatWorkspace(runtimeManager.currentWorkspace)
    }

    /// A new chat starts in the Chat tab, and in the Code tab once a folder is open.
    private var offersAsk: Bool { router.inChatTab || hasCodeProject }

    var body: some View {
        ZStack(alignment: .top) {
            if appState.isSearchPresented {
                Color.clear
                    .ignoresSafeArea()
                    .mokunDismissScrim { appState.isSearchPresented = false }
                    .transition(.opacity)
                GlobalSearchPalette(
                    workspaceName: router.workspaceName,
                    offersIncognito: router.inChatTab,
                    offersAsk: offersAsk,
                    offersText: hasCodeProject,
                    kind: $kind,
                    onOpen: { row in
                        appState.isSearchPresented = false
                        open(row)
                    },
                    onRun: { automation in
                        appState.isSearchPresented = false
                        run(automation)
                    },
                    onDismiss: { appState.isSearchPresented = false }
                )
                .padding(.top, 96)
                .transition(.opacity.combined(with: .scale(scale: 0.98, anchor: .top)))
            }
        }
        .animation(MokunMotion.standard, value: appState.isSearchPresented)
        .onReceive(NotificationCenter.default.publisher(for: .mokunSearchEverything)) { note in
            guard apiService.isConnected || appState.isSearchPresented else { return }
            let wanted = GlobalSearchKindFilter.requested(by: note)
            // Without a code project there are no files to look in: the open workspace's chats are searched.
            let scope = wanted == .text && !hasCodeProject ? .workspace : GlobalSearchScope.requested(by: note)
            let wantsText = wanted == .text && hasCodeProject
            let changes = appState.searchScope != scope || (kind == .text) != wantsText
            appState.searchScope = scope
            if appState.isSearchPresented, !changes {
                appState.isSearchPresented = false
            } else {
                if !appState.isSearchPresented || changes { kind = wantsText ? .text : .all }
                appState.isSearchPresented = true
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .mokunOpenFolder)) { _ in
            ModeSwitchCoordinator.chooseAndLaunchCodeWorkspace(
                appState: appState,
                runtimeManager: runtimeManager,
                recentProjects: recentProjects
            )
        }
    }

    private func open(_ row: GlobalSearchCatalog.Row) {
        switch row.content {
        case .command(let command): run(command)
        case .hit(let hit):
            switch hit.kind {
            case .chat: router.openChat(sessionId: hit.sessionId ?? hit.hitId, projectId: hit.projectId)
            case .project: router.openProject(id: hit.projectId ?? hit.hitId)
            case .artifact: openArtifact(hit)
            }
        case .line(let path, let line): openLine(line.line, of: path)
        case .automation(let automation):
            showAutomationsTab()
            appState.openAgentEditor(name: automation.name, projectId: automation.projectId)
        case .setting(let hit): appState.presentSettings(landing: hit.landing)
        case .ask(let text):
            let list = SessionListViewModel()
            list.createSession(apiService: apiService, appState: appState, firstMessage: text)
        case .showAll: break
        }
    }

    /// Automations, Skills and Connectors are pages of the Chat and the Code tab; only the Design tab switches.
    private func showAutomationsTab() {
        if appState.surfaceMode == .code {
            appState.dismissModal()
        } else {
            router.showChatTab()
        }
    }

    private func run(_ command: GlobalSearchCommand) {
        switch command {
        case .newChat:
            appState.navigationGuard.run {
                appState.dismissModal()
                appState.showChat()
                NotificationCenter.default.post(name: .mokunCreateNewChat, object: nil)
            }
        case .newIncognitoChat:
            appState.dismissModal()
            NotificationCenter.default.post(name: .mokunCreateIncognitoChat, object: nil)
        case .newProject:
            router.showChatTab()
            appState.presentNewProject()
        case .library:
            router.showChatTab()
            appState.presentLibrary()
        case .archive:
            router.showChatTab()
            appState.presentArchive()
        case .agents:
            showAutomationsTab()
            appState.presentAgents()
        case .skills:
            showAutomationsTab()
            appState.presentAppPage(.skills)
        case .connectors:
            showAutomationsTab()
            appState.presentAppPage(.connectors)
        case .settings:
            appState.presentSettings()
        case .customize:
            appState.presentCustomize()
        case .onboarding:
            appState.dismissModal()
            appState.isOnboardingPresented = true
        }
    }

    /// ⌘↵ on an automation: the Automations page's Run path (`AgentStartRouting`), then its run chat.
    private func run(_ automation: GlobalSearchAutomation) {
        // Agents live in the chat runtime; in Code mode the app's own client talks to a runtime that holds none.
        guard let api = background?.agentActions() ?? (background == nil ? apiService : nil) else {
            appState.showToast(String(localized: "Chat is not running, so automations cannot be reached."), isError: true)
            return
        }
        let request = AgentRunRequest(name: automation.name, projectId: automation.projectId)
        let chatRuntime: () -> AgentLinkAPI? = { [weak background] in background?.agentActions() }
        Task {
            do {
                let sessionId = try await AgentStartRouting.start(request, on: api, chatRuntime: chatRuntime)
                SessionListViewModel.focusSession(id: sessionId, apiService: apiService, appState: appState)
            } catch let refusal as AgentRunRefusal where refusal.needsTrust {
                showAutomationsTab()
                appState.openAgentEditor(name: automation.name, projectId: automation.projectId)
                appState.showToast(String(localized: "\(automation.title) needs your trust before it can run."), isError: true)
            } catch {
                appState.showToast(String(localized: "Could not start \(automation.title) — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    private func openLine(_ line: Int?, of path: String) {
        guard let root = apiService.scope?.filesRoot else { return }
        appState.navigationGuard.run {
            appState.dismissModal()
            appState.showChat()
            editorStore.openFile(workspaceRoot: root, relativePath: path, lines: line.map { $0...$0 })
        }
    }

    /// A project file opens in the editor, as from Go to File. A delivered one as on the Library page:
    /// Canvas files beside the displayed chat, others in their app.
    private func openArtifact(_ hit: GlobalSearchHit) {
        guard let path = hit.absolutePath else { return }
        if hit.area == .workspace, let relative = hit.path { return openLine(nil, of: relative) }
        if router.inChatTab, CanvasRenderer.canOpen(path: path), let sessionId = apiService.displayedSessionId {
            appState.navigationGuard.run {
                appState.dismissModal()
                canvasStore.open(path: path, sessionId: sessionId)
                appState.showChat()
            }
        } else if !NSWorkspace.shared.open(URL(fileURLWithPath: path)) {
            appState.showToast(String(localized: "Couldn't open \(hit.title)"), isError: true)
        }
    }
}
