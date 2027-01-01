// MokunApp.swift
// Main entry point for Mokun macOS GUI

import MokunGUIKit
import SwiftUI
import UserNotifications

extension Notification.Name {
    static let mokunCreateNewChat = Notification.Name("mokunCreateNewChat")
    static let mokunOpenFolder = Notification.Name("mokunOpenFolder")
    static let mokunFocusChatComposer = Notification.Name("mokunFocusChatComposer")
    static let mokunPrefillChatComposer = Notification.Name("mokunPrefillChatComposer")
    static let mokunBeginEditUserMessage = Notification.Name("mokunBeginEditUserMessage")
    /// Ask the composer to run its working-folder picker — the one code path that also confirms the folder index.
    static let mokunPickWorkingFolder = Notification.Name("mokunPickWorkingFolder")
    /// `object` is an `AttachmentImport` dropped on the chat area outside the composer.
    static let mokunAttachDroppedContent = Notification.Name("mokunAttachDroppedContent")
    static let mokunFindInThread = Notification.Name("mokunFindInThread")
    static let mokunStopGeneration = Notification.Name("mokunStopGeneration")
    static let mokunDecreaseChatFontSize = Notification.Name("mokunDecreaseChatFontSize")
    static let mokunIncreaseChatFontSize = Notification.Name("mokunIncreaseChatFontSize")
    static let mokunToggleInspector = Notification.Name("mokunToggleInspector")
    static let mokunToggleSidebar = Notification.Name("mokunToggleSidebar")
    /// The View menu's Show Code / Chat / Design; the object is the `ClientSurface`.
    static let mokunSwitchSurface = Notification.Name("mokunSwitchSurface")
    static let mokunRevealActiveEditorFile = Notification.Name("mokunRevealActiveEditorFile")
}

// MARK: - Chat Font Size Environment Key

struct ChatFontSizeKey: EnvironmentKey {
    static let defaultValue: Double = ChatTextSize.defaultPoints
}

extension EnvironmentValues {
    var chatFontSize: Double {
        get { self[ChatFontSizeKey.self] }
        set { self[ChatFontSizeKey.self] = newValue }
    }
}

@main
struct MokunApp: App {
    @State private var appState = MokunAppState()
    @State private var apiService = MokunAPIService.shared
    @State private var runtimeManager = RuntimeManager()
    @State private var recentProjects = RecentProjectsStore()
    @State private var chatProjects = ChatProjectStore()
    @State private var editorStore = WorkspaceEditorStore()
    @State private var explorerStore = WorkspaceExplorerStore()
    @State private var canvasStore = ChatCanvasStore()
    @State private var designViewers = DesignViewerFocus()
    @State private var browserStore = BrowserPaneStore()
    @State private var referenceInbox = ComposerReferenceInbox()
    @State private var changesReview = ChangesReviewStore()
    @State private var workspaceChanges = WorkspaceChangesModel()
    @State private var gitStripStore = GitStripStore()
    @State private var chatFilesStore = ChatFilesStore()
    @State private var overviewDisclosure = OverviewDisclosureStore()
    @State private var projectTrust = ProjectTrustViewModel()
    @State private var agentsBackground = AgentsBackgroundModel()
    @State private var runtimeConnection = RuntimeConnectionModel()
    @State private var loginItem = LoginItemModel()
    @State private var appUpdates = AppUpdateModel()
    @State private var notificationRouter = MokunNotificationRouter()
    @Environment(\.openWindow) private var openWindow
    /// The runtime boot below runs once, however often the window is reopened.
    @State private var didBoot = false
    @AppStorage(MokunDefaultsKey.chatFontSize) private var chatFontSize: Double = MokunDefaultsKey.Default.chatFontSize
    @AppStorage(MokunDefaultsKey.chatToolDensity) private var chatToolDensityRaw: String = MokunDefaultsKey.Default.chatToolDensity
    @AppStorage(MokunDefaultsKey.appearanceMode) private var appearanceModeRaw: String = MokunDefaultsKey.Default.appearanceMode

    // AppDelegate handles applicationWillTerminate so we can kill the runtime
    // synchronously before the process exits.
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    init() {
        MokunFonts.registerFonts()
        // Single document window — suppress macOS View → Tab Bar / Merge Windows.
        NSWindow.allowsAutomaticWindowTabbing = false
        // Compile the artifact network rule list now so the first preview never waits on it.
        ArtifactNetworkRuleList.shared.warmUp()
    }

    var body: some Scene {
        WindowGroup(id: Self.mainWindowId) {
            rootView
                .environment(appState)
                .environment(apiService)
                .environment(runtimeManager)
                .environment(recentProjects)
                .environment(agentsBackground)
                .environment(loginItem)
                .environment(appUpdates)
                .environment(chatProjects)
                .environment(editorStore)
                .environment(explorerStore)
                .environment(canvasStore)
                .environment(designViewers)
                .environment(browserStore)
                .environment(referenceInbox)
                .environment(changesReview)
                .environment(workspaceChanges)
                .environment(gitStripStore)
                .environment(chatFilesStore)
                .environment(overviewDisclosure)
                .environment(projectTrust)
                .environment(\.chatFontSize, chatFontSize)
                .onChange(of: chatFontSize, initial: true) { _, points in
                    MokunTextScale.shared.follow(chatPoints: points)
                }
                .environment(\.chatToolDensity, ChatToolDensity.current(chatToolDensityRaw))
                // Citation links: answers grounded in project knowledge cite
                // sources as file:// markdown links — clicking one reveals the
                // document in Finder instead of trying to open it in-app.
                .environment(\.openURL, OpenURLAction { url in
                    switch AppOpenURLRoute.decide(url, externalSchemes: ChatLinkOpenPolicy.externalSchemes) {
                    case .revealFile:
                        NSWorkspace.shared.activateFileViewerSelecting([url])
                        return .handled
                    case .agentLink:
                        appState.agentLinks.receive(url)
                        return .handled
                    case .system:
                        if ChatLinkOpenPolicy.isWebURL(url), BrowserPaneChatRouter.isDevOrigin != nil {
                            ChatLinkOpenPolicy.open(url)
                            return .handled
                        }
                        return .systemAction
                    case .refuse:
                        return .discarded
                    }
                })
                .tint(MokunTheme.accent)
                .preferredColorScheme(appearanceMode.preferredColorScheme)
                .frame(minWidth: MainShellLayout.minimumWindowSize.width, minHeight: MainShellLayout.minimumWindowSize.height)
                .background(WindowChromeConfigurator(appearanceMode: appearanceMode, translucentGround: true))
                .onReceive(NotificationCenter.default.publisher(for: .mokunRevealActiveEditorFile)) { _ in
                    if let path = editorStore.activeTab?.relativePath { explorerStore.reveal(path) }
                }
                .onAppear {
                    // Editor saves go through the runtime so they land in the
                    // checkpoint plane and stay undoable via /rewind.
                    editorStore.fileWriter = apiService
                    // Explorer create/rename/delete take the same runtime path.
                    explorerStore.fileOperator = apiService
                    explorerStore.editorStore = editorStore
                    browserStore.client = apiService
                    browserStore.workflowClient = apiService
                    browserStore.references = referenceInbox
                    browserStore.onOpen = { changesReview.close(in: $0) }
                    BrowserPaneChatRouter.isDevOrigin = { url in
                        await apiService.browserPaneDevOrigins(
                            url: url.absoluteString, sessionId: apiService.displayedSessionId
                        )?.isDevOrigin == true
                    }
                    BrowserPaneChatRouter.openInPane = { url in
                        browserStore.openLink(
                            url, tabs: apiService.workspace.browserPane?.tabs ?? [], sessionId: apiService.displayedSessionId)
                    }
                    BrowserPaneChatRouter.show = { target in
                        browserStore.show(
                            target, tabs: apiService.workspace.browserPane?.tabs ?? [], sessionId: apiService.displayedSessionId)
                    }
                    // Answer file links (`file://…#L42`) open in the editor
                    // (code) or the Canvas (chat HTML, a code session's mockups) instead of another app.
                    ChatLinkOpenPolicy.rootsProvider = {
                        [apiService.scope?.filesRoot, apiService.scope?.workspaceRoot, apiService.scope?.workingFolder]
                            .compactMap { $0 }.filter { !$0.isEmpty }
                    }
                    // `mokun://settings/<pane>` in an answer opens that pane; an unknown pane opens Settings.
                    ChatLinkOpenPolicy.settingsRouter = { pane in
                        appState.presentSettings(SettingsCategory(rawValue: pane))
                    }
                    ChatLinkOpenPolicy.localFileRouter = { url, lines in
                        switch LocalFileLinkRoute.decide(
                            file: url,
                            lines: lines,
                            surfaceMode: appState.surfaceMode,
                            workspaceRoot: apiService.scope?.filesRoot
                        ) {
                        case .editor(let root, let relativePath, let lines):
                            editorStore.openFile(workspaceRoot: root, relativePath: relativePath, lines: lines)
                            return true
                        case .canvas(let path) where appState.surfaceMode == .code:
                            canvasStore.open(path: path, sessionId: apiService.displayedSessionId)
                            return true
                        case .canvas(let path):
                            NotificationCenter.default.post(
                                name: .mokunPinCanvasArtifact,
                                object: nil,
                                userInfo: ["path": path, "sessionId": apiService.displayedSessionId ?? ""]
                            )
                            return true
                        case .system:
                            return false
                        }
                    }
                    appDelegate.runtimeManager = runtimeManager
                    runtimeManager.terminalRoots = { [appState] in appState.terminalTabs.heldRoots }
                    if !MokunRuntimeEnvironment.isInert { runtimeManager.startTurnPower() }
                    appDelegate.appState = appState
                    appDelegate.apiService = apiService
                    appDelegate.agents = agentsBackground
                    agentsBackground.openWindow = { openWindow(id: Self.mainWindowId) }
                    appDelegate.editorStore = editorStore
                    appState.agentLinks.onNeedsWindow = { [agentsBackground] in agentsBackground.showMainWindow() }
                    appDelegate.openProjectFolder = { [appState, runtimeManager, recentProjects] folder in
                        ModeSwitchCoordinator.launchCodeWorkspace(folder, appState: appState, runtimeManager: runtimeManager, recentProjects: recentProjects)
                    }
                    appDelegate.flushHeldLinks()

                    // Inert boot: under XCTest (or MOKUN_INERT=1) the app must not
                    // reap processes or spawn runtimes — a test host touching
                    // ~/.mokun/run would kill a live dev session.
                    guard !MokunRuntimeEnvironment.isInert, !didBoot else { return }
                    didBoot = true
                    runtimeConnection.follow(runtime: runtimeManager, api: apiService, chatProjects: chatProjects)
                    agentsBackground.follow(
                        api: apiService, runtime: runtimeManager, appState: appState, recents: recentProjects, chatProjects: chatProjects
                    )
                    notificationRouter.start(api: apiService, background: agentsBackground)

                    // Reap only genuinely stale processes from a previous crash;
                    // live sessions keep their lease heartbeat and are yielded to.
                    runtimeManager.killStaleProcesses()
                    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { @Sendable _, _ in }

                    // Warm both surfaces: the pool keeps the chat runtime and
                    // the most recently used code runtime, so the first switch
                    // in either direction attaches instantly. Preload skips on
                    // a full pool — never evicts.
                    Task { @MainActor in
                        if let chatRoot = try? chatProjects.ensureActiveProjectRoot() {
                            await runtimeManager.preload(workspace: chatRoot, mode: .chat)
                        }
                        if let codePath = appState.lastCodeWorkspacePath,
                           FileManager.default.fileExists(atPath: codePath) {
                            await runtimeManager.preload(
                                workspace: URL(fileURLWithPath: codePath),
                                mode: .code
                            )
                        }
                    }

                    // Honor a persisted "Allow companion app" toggle across app
                    // restarts — the phone expects the Mac to come back on its own.
                    if UserDefaults.standard.bool(forKey: MokunDefaultsKey.companionEnabled) {
                        Task { @MainActor in
                            let port = UserDefaults.standard.integer(forKey: MokunDefaultsKey.companionPort)
                            await runtimeManager.startCompanion(port: port > 0 ? port : 8790)
                        }
                    }
                }
        }
        .windowStyle(.hiddenTitleBar)
        .windowResizability(.contentMinSize)
        .defaultSize(width: 1200, height: 800)
        // Opened files and links go to `MokunAppDelegate.application(_:open:)`, which brings the
        // window that exists to the front; SwiftUI would otherwise open a new window for each.
        .handlesExternalEvents(matching: [])
        // A start by a folder or a link counts as an external event too: without this it gets no window.
        .defaultLaunchBehavior(.presented)
        .commands {
            MokunMenuCommands(appState: appState, apiService: apiService, canvasStore: canvasStore, changesReview: changesReview, designViewers: designViewers, updates: appUpdates)
        }

        // Agents run with no window open: the menu bar item stays while one has a
        // schedule or folder trigger, or while a run waits for you.
        MenuBarExtra(isInserted: Binding(get: { agentsBackground.showsMenuBar }, set: { _ in })) {
            AgentMenuBarContent(model: agentsBackground)
                .tint(MokunTheme.accent)
                .preferredColorScheme(appearanceMode.preferredColorScheme)
        } label: {
            AgentMenuBarLabel(model: agentsBackground)
        }
        .menuBarExtraStyle(.window)
    }

    static let mainWindowId = "main"

    private var appearanceMode: MokunAppearanceMode {
        MokunAppearanceMode(rawValue: appearanceModeRaw) ?? .system
    }

    @ViewBuilder
    private var rootView: some View {
        Group {
            if appState.isOnboardingPresented {
                OnboardingView()
            } else {
                switch runtimeManager.state {
                case .stopped, .crashed:
                    WelcomeView()
                case .launching:
                    LaunchingView()
                case .relaunching, .running:
                    ContentView()
                }
            }
        }
        // macOS draws a heavy rectangular focus ring when tabbing — hide it app-wide.
        // Keyboard navigation still works; selection uses our own chrome.
        .focusEffectDisabled()
        .background { if !appState.isOnboardingPresented { OnboardingReturnFrameRestorer() } }
        // One flat ground behind every root page — shell, launch, welcome and onboarding.
        .shellWindowBackground(translucent: true)
    }
}

