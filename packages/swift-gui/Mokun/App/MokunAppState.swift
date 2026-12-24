// MokunAppState.swift

import MokunGUIKit
import SwiftUI
import UserNotifications

struct MokunToastMessage: Identifiable, Equatable {
    let id = UUID()
    let text: String
    let isError: Bool
    /// Reversible actions offer Undo in place instead of a confirm dialog.
    var actionTitle: String? = nil
    var action: (@MainActor () -> Void)? = nil

    static func == (lhs: MokunToastMessage, rhs: MokunToastMessage) -> Bool {
        lhs.id == rhs.id
    }
}

@MainActor
@Observable
final class MokunAppState {
    /// Settings is a dialog over the main area (`ShellModalHost`).
    var presentedModal: ShellModal?
    /// The ⌘K palette is open (`GlobalSearchHost`).
    var isSearchPresented = false
    /// What the open palette searches (set by whoever opens or re-opens it).
    var searchScope: GlobalSearchScope = .all
    /// Native sheets and alerts currently open (`mokunSheet`); they float above the window, so the shell dims behind them.
    private var backdropHolders: Set<UUID> = []
    /// The shell sits dimmed and blurred behind a dialog, a sheet or the palette (`ShellBackdrop`).
    var dimsShell: Bool { presentedModal != nil || isSearchPresented || !backdropHolders.isEmpty }

    func holdBackdrop(_ id: UUID, _ isOpen: Bool) {
        if isOpen { backdropHolders.insert(id) } else { backdropHolders.remove(id) }
    }
    /// Chat tab: the page shown in place of the chat (`ChatDestination`); nil = the chat. Changed only by `setChatDestination`.
    private(set) var chatDestination: ChatDestination?
    /// The project whose home `.projectHome` shows — a chat project's id or a code workspace's root, told apart by
    /// `projectHomeKind` — and the home's tab; set only by `presentProjectHome`.
    private(set) var projectHomeId: String?
    private(set) var projectHomeKind: ProjectKind = .chat
    var projectHomeTab: ProjectHomeTab = .chats
    /// What the Code start page takes when it appears (its folder, a prompt); consumed once.
    private(set) var codeStartSeed: CodeStartSeed?
    /// The chat whose kept files the open home's Files tab shows (set by "In the project"; the tab takes it once).
    var projectFilesChatFocus: String?
    /// The section each project's Knowledge and Settings tab shows; in memory only.
    private(set) var projectHomeSections = ProjectHomeSectionMemory()
    /// The New-project sheet is open (`NewChatProjectHost` shows it).
    var isNewProjectPresented = false
    /// Chat tab: "project settings" entry points outside the Chat tab's own views (composer menus, the privacy
    /// pane) reach the home through the window, which holds the project store. False when the Design tab is
    /// in front: an open design still lists its panes in the Settings window.
    @ObservationIgnored var chatProjectSettingsOpener: ((CustomizePane?) -> Bool)?
    /// Page (and segment) the Settings window opens on; the window takes it once it shows.
    var settingsLanding: SettingsLanding? = nil
    /// The page the Settings window showed last (in memory); "Settings" reopens there.
    var lastSettingsLanding: SettingsLanding? = nil
    /// The page the open Settings window shows now (set by the window; nil while it is closed).
    var settingsPage: SettingsDestination? = nil
    /// Where the Providers pane lands when it shows (all models, one provider, the Add-provider sheet); it takes it once.
    var providersTarget: ProvidersTarget? = nil
    /// Bumped to ask the composer's model chip to open its picker (sending with no model leads there).
    var modelPickerRequest = 0
    var selectedSessionId: String? = nil
    /// A code chat of a sleeping workspace is open read-only while that workspace's runtime starts; its name.
    var startingWorkspaceName: String?
    var inputText: String = ""
    /// The terminal drawer's tabs, held here so their shells outlive any view that shows them.
    @ObservationIgnored let terminalTabs = TerminalTabStore()
    /// First-run onboarding replaces the start screen while true.
    var isOnboardingPresented = OnboardingPresentation.shouldPresentAtLaunch()
    /// A starter prompt for the next composer to appear (onboarding "Try one").
    var pendingComposerPrefill: String?
    /// The same for the Design start page, whose brief field is not a chat composer.
    var pendingDesignBrief: String?
    var toast: MokunToastMessage?
    /// Where the Agents page goes when it shows: set from a chat, consumed once by the page.
    var agentsIntent: AgentsPageIntent?
    /// The Agents page's state outlives the page: opening a run chat swaps the page out, and the editor with its
    /// dry run must still be there when the person comes back. One per API service (a project switch brings a new one).
    private(set) var agentsPage: (api: ObjectIdentifier, model: AgentsViewModel)?
    /// Opens an agent's editor in the project that owns it; set by the window (it holds the project stores).
    @ObservationIgnored var agentEditorOpener: ((String, String?) -> Void)?
    /// The `@` start whose call is still running, per chat ("Starting…"); the saved "Started" row is the runtime's notice.
    var startingAgents: [String: AgentStarting] = [:]
    /// Agent links ("mokun://agent/run?…") waiting for the first-time confirmation, and the allowed ones.
    let agentLinks = AgentLinkCoordinator()
    /// An `.mcpb` file the Finder opened in Mokun: the Connectors page takes it once.
    var pendingMcpBundle: URL?
    /// Unsaved work on the page in front (the agent editor) that the sidebar and the tab switch must not lose.
    let navigationGuard = NavigationGuard()
    /// A right inspector (column or compact popover) is on screen; it reports itself (`RightInspectorView`).
    var isInspectorOnScreen = false
    /// Start notice of the sub-agent run the inspector's Agents tab shows in detail; nil lists them all.
    var inspectedSubAgentStartId: String?
    /// auto = width-gated; shown/hidden = user override via ⌘⌥I.
    var inspectorMode: String {
        didSet { UserDefaults.standard.set(inspectorMode, forKey: MokunDefaultsKey.inspectorMode) }
    }
    /// auto = width-gated; hidden = user collapsed the navigation column (⌃⌘S).
    var sidebarMode: String {
        didSet { UserDefaults.standard.set(sidebarMode, forKey: MokunDefaultsKey.sidebarMode) }
    }
    /// Which pane a window too narrow to split shows while a Canvas / editor is open.
    var companionFocus: ShellCompanionFocus = .companion
    var surfaceMode: MokunSurfaceMode {
        didSet {
            UserDefaults.standard.set(surfaceMode.rawValue, forKey: MokunDefaultsKey.surfaceMode)
        }
    }
    var highlightMessageId: String? = nil
    /// The chat a search hit aims `highlightMessageId` at; nil for a highlight the open chat raised itself (find bar).
    private(set) var highlightSessionId: String?

    func highlightMessage(_ messageId: String, inSession sessionId: String) {
        highlightSessionId = sessionId
        highlightMessageId = messageId
    }

    /// A chat opened: a highlight left over for another chat (one that never resolved) must not steer this open.
    func dropHighlightNotAimed(at openedSessionId: String?) {
        defer { if highlightMessageId == nil { highlightSessionId = nil } }
        guard highlightMessageId != nil, highlightSessionId != openedSessionId else { return }
        highlightMessageId = nil
    }
    var lastCodeWorkspacePath: String? {
        didSet {
            UserDefaults.standard.set(lastCodeWorkspacePath, forKey: MokunDefaultsKey.lastCodeWorkspacePath)
        }
    }
    var chatStreamRevealMode: String = "smooth"

    init() {
        let rawMode = UserDefaults.standard.string(forKey: MokunDefaultsKey.surfaceMode) ?? MokunSurfaceMode.code.rawValue
        surfaceMode = MokunSurfaceMode(rawValue: rawMode) ?? .code
        lastCodeWorkspacePath = UserDefaults.standard.string(forKey: MokunDefaultsKey.lastCodeWorkspacePath)
        inspectorMode = Self.loadInspectorMode()
        sidebarMode = UserDefaults.standard.string(forKey: MokunDefaultsKey.sidebarMode) == "hidden" ? "hidden" : "auto"
    }

    func presentSettings(_ category: SettingsCategory? = nil) {
        presentSettings(landing: category.map(SettingsLanding.app)
            ?? SettingsLanding.resumed(lastSettingsLanding, mode: surfaceMode))
    }

    /// Settings › Providers on a given row: the pane takes `target` once it shows.
    func presentProviders(_ target: ProvidersTarget) {
        providersTarget = target
        presentSettings(.providers)
    }

    func presentSettings(landing: SettingsLanding?) {
        if let landing {
            settingsLanding = landing
            settingsPage = landing.destination
        }
        presentedModal = .settings
    }

    var presentedModalIsSettings: Bool { presentedModal == .settings }

    /// The Settings window is up on the page that speaks for the shared space of the chats of no project.
    var settingsSpeaksForSharedSpace: Bool {
        guard presentedModal == .settings, surfaceMode == .chat, case .app(let category)? = settingsPage else { return false }
        return category.speaksForSharedSpace
    }

    /// Settings on a pane of the open project. Neither a chat project nor a code workspace has a group in the
    /// Settings window: their panes live on the home's Knowledge and Settings tabs.
    func presentCustomize(_ pane: CustomizePane? = nil) {
        if surfaceMode == .chat, chatProjectSettingsOpener?(pane) == true { return }
        if surfaceMode == .code, let root = lastCodeWorkspacePath {
            let section = ProjectHomeSection.section(for: pane, kind: .code)
            dismissModal()
            presentProjectHome(SessionListCatalog.standardizedRoot(root), kind: .code, tab: section.tab, section: section)
            return
        }
        // No project to speak for: Skills and Connectors are the app's own pages.
        if surfaceMode == .code, let page = ChatDestination.appPage(for: pane) { return presentAppPage(page) }
        presentSettings(landing: pane.map(SettingsLanding.project)
            ?? SettingsProjectGroup.firstLanding(for: surfaceMode, onDesignTab: surfaceMode == .chat))
    }

    /// The home of project `projectId` (a chat project's id, or a code workspace's root for `.code`) in the main
    /// area, on `tab`. A `section` selects its tab too; without one the tab shows the section it was left on.
    func presentProjectHome(
        _ projectId: String,
        kind: ProjectKind = .chat,
        tab: ProjectHomeTab = .chats,
        section: ProjectHomeSection? = nil
    ) {
        navigationGuard.run { [self] in
            projectHomeId = projectId
            projectHomeKind = kind
            if let section { projectHomeSections.select(section, in: projectId) }
            projectHomeTab = section?.tab ?? tab
            setChatDestination(.projectHome)
        }
    }

    /// The Code tab's start page: a prompt box whose folder chip starts at `folder` (the last used one when nil),
    /// with `draft` typed in. Never a system dialog.
    func showCodeStart(folder: String? = nil, draft: String? = nil) {
        guard chatDestination != .codeStart else { return dismissModal() }
        codeStartSeed = CodeStartSeed(folderPath: folder, draft: draft)
        dismissModal()
        setChatDestination(.codeStart)
    }

    /// A code workspace is open now: the start page has done its job.
    func leaveCodeStart() {
        if chatDestination == .codeStart { setChatDestination(nil) }
    }

    func takeCodeStartSeed() -> CodeStartSeed? {
        defer { codeStartSeed = nil }
        return codeStartSeed
    }

    /// The Files tab of `projectId`'s home, limited to the files `sessionId` kept in the project.
    func showKeptFiles(ofChat sessionId: String, inProject projectId: String) {
        projectFilesChatFocus = sessionId
        presentProjectHome(projectId, tab: .files)
    }

    /// The open home shows `section` (its list, the glance's "Edit", the Sources and Memories links).
    func showProjectHomeSection(_ section: ProjectHomeSection) {
        guard let projectId = projectHomeId else { return }
        projectHomeSections.select(section, in: projectId)
        projectHomeTab = section.tab
    }

    /// Sub-agent details for the run whose start notice is `startMessageId`.
    func presentSubAgent(startMessageId: String) {
        presentedModal = .subAgent(startMessageId: startMessageId)
    }

    /// Opens a run in the inspector's Sub-Agents tab, or in the dialog when no inspector is on screen
    /// (or the run has no record the tab could list).
    func openSubAgent(startMessageId: String, hasRunRecord: Bool = true) {
        guard isInspectorOnScreen, hasRunRecord else {
            presentSubAgent(startMessageId: startMessageId)
            return
        }
        inspectedSubAgentStartId = startMessageId
        UserDefaults.standard.set(InspectorTab.agents.rawValue, forKey: MokunDefaultsKey.rightInspectorSelectedTab)
    }

    /// The design-system import's progress dialog (`DesignImportDialog`).
    func presentDesignImport() {
        presentedModal = .designImport
    }

    /// The lightbox for the image at `path`.
    func presentImage(path: String) {
        presentedModal = .image(path: path)
    }

    func setStartingAgent(_ agent: AgentStarting?, in sessionId: String?) {
        startingAgents[sessionId ?? ""] = agent
    }

    /// The one way off (or onto) a page: leaving unsaved work asks first (`NavigationGuard`).
    func setChatDestination(_ destination: ChatDestination?) {
        guard destination != chatDestination else { return }
        navigationGuard.run { [self] in chatDestination = destination }
    }

    /// The Agents page with `intent` applied (an agent's editor, or a new agent made from a chat).
    func openAgents(_ intent: AgentsPageIntent? = nil) {
        agentsIntent = intent
        setChatDestination(.agents)
        dismissModal()
    }

    func agentsViewModel(api: MokunAPIService) -> AgentsViewModel {
        if let agentsPage, agentsPage.api == ObjectIdentifier(api) { return agentsPage.model }
        agentsPage?.model.cancelPendingWork()
        let model = AgentsViewModel(api: api)
        agentsPage = (ObjectIdentifier(api), model)
        return model
    }

    /// An agent's editor, in the project the agent belongs to (`projectId` nil = the current one).
    func openAgentEditor(name: String, projectId: String?) {
        guard let agentEditorOpener else { return openAgents(.edit(name: name)) }
        agentEditorOpener(name, projectId)
    }

    /// Close any dialog and show the chat.
    func dismissModal() {
        presentedModal = nil
    }

    /// Prefer explicit `inspectorMode`; migrate legacy `rightInspectorVisible` once.
    private static func loadInspectorMode() -> String {
        if let mode = UserDefaults.standard.string(forKey: MokunDefaultsKey.inspectorMode),
           mode == "auto" || mode == "shown" || mode == "hidden" {
            return mode
        }
        if UserDefaults.standard.object(forKey: MokunDefaultsKey.rightInspectorVisible) != nil {
            let visible = UserDefaults.standard.bool(forKey: MokunDefaultsKey.rightInspectorVisible)
            let migrated = visible ? "shown" : "hidden"
            UserDefaults.standard.set(migrated, forKey: MokunDefaultsKey.inspectorMode)
            return migrated
        }
        return "auto"
    }

    func rememberCodeWorkspace(_ url: URL) {
        guard !MokunAppPaths.isChatWorkspace(url) else { return }
        lastCodeWorkspacePath = url.standardizedFileURL.path
    }

    private var toastDismissTask: Task<Void, Never>?

    /// Toasts require an explicit `isError`, so a benign confirmation never shows a
    /// warning triangle.
    func showToast(
        _ text: String,
        isError: Bool,
        actionTitle: String? = nil,
        action: (@MainActor () -> Void)? = nil
    ) {
        toastDismissTask?.cancel()
        let message = MokunToastMessage(text: text, isError: isError, actionTitle: actionTitle, action: action)
        toast = message
        let messageId = message.id
        let visibleSeconds = action == nil ? MokunMotion.toastSeconds : MokunMotion.toastActionSeconds
        toastDismissTask = Task { @MainActor in
            try? await Task.sleep(for: .seconds(visibleSeconds))
            guard !Task.isCancelled, toast?.id == messageId else { return }
            toast = nil
        }
    }

    func dismissToast() {
        toastDismissTask?.cancel()
        toast = nil
    }
}

// MARK: - Surface Mode

enum MokunSurfaceMode: String, CaseIterable, Identifiable, Decodable {
    case code
    case chat

    var id: String { rawValue }

    var label: String {
        switch self {
        case .code: return String(localized: "Code", comment: "Surface mode: coding workspace")
        case .chat: return String(localized: "Chat", comment: "Surface mode: chat")
        }
    }

    var systemImage: String {
        switch self {
        case .code: return "chevron.left.forwardslash.chevron.right"
        case .chat: return "bubble.left.and.bubble.right"
        }
    }
}

enum MokunAppPaths {
    static var applicationSupportRoot: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
        return base.appendingPathComponent("mokun", isDirectory: true)
    }

    static var chatWorkspaceURL: URL {
        chatWorkspaceURL(under: applicationSupportRoot)
    }

    /// Root-relative variants — the shipping app passes `applicationSupportRoot`,
    /// tests pass a temp directory. Keeps one definition of the layout.
    static func chatWorkspaceURL(under root: URL) -> URL {
        root.appendingPathComponent("Chat Workspace", isDirectory: true)
    }

    static var chatProjectsRootURL: URL {
        applicationSupportRoot
            .appendingPathComponent("Chat Projects", isDirectory: true)
            .appendingPathComponent("Projects", isDirectory: true)
    }

    static func ensureChatWorkspace() throws -> URL {
        try ensureChatWorkspace(under: applicationSupportRoot)
    }

    @discardableResult
    static func ensureChatWorkspace(under appSupportRoot: URL) throws -> URL {
        let root = chatWorkspaceURL(under: appSupportRoot)
        let fm = FileManager.default
        // Only the project folder: `artifacts/` and `uploads/` are per chat
        // (`chats/<sessionId>/…`), created by the runtime when a chat writes.
        try fm.createDirectory(at: root, withIntermediateDirectories: true)
        return root
    }

    static func nodeCompileCacheURL(under root: URL) -> URL {
        root.appendingPathComponent("node-compile-cache", isDirectory: true)
    }

    /// Node's on-disk bytecode cache. A failed create leaves the variable unset
    /// so the runtime still starts.
    static func applyNodeCompileCache(
        to environment: inout [String: String],
        under root: URL = applicationSupportRoot
    ) {
        let url = nodeCompileCacheURL(under: root)
        guard (try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)) != nil else {
            return
        }
        environment["NODE_COMPILE_CACHE"] = url.path
    }

    static func isChatWorkspace(_ url: URL?) -> Bool {
        guard let url else { return false }
        let path = url.standardizedFileURL.path
        let defaultPath = chatWorkspaceURL.standardizedFileURL.path
        let projectsPath = chatProjectsRootURL.standardizedFileURL.path
        return path == defaultPath || path.hasPrefix(projectsPath + "/")
    }
}

