// ContentView.swift
// Main content view — Claude Code-style sidebar + detail pane.

import SwiftUI

struct ContentView: View {
    @Environment(MokunAppState.self) var appState
    @Environment(MokunAPIService.self) var apiService
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recentProjects
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(AgentsBackgroundModel.self) private var background: AgentsBackgroundModel?
    @Environment(McpProjectTrustViewModel.self) var mcpProjectTrust
    @Environment(ChatCanvasStore.self) private var canvasStore
    @Environment(ChatFilesStore.self) private var chatFiles
    @Environment(WorkspaceEditorStore.self) private var editorStore
    @Environment(BrowserPaneStore.self) private var browserStore
    @State var vm = AppShellViewModel()
    @State var designStore = DesignTabStore()
    @State private var appManagementPermission = AppManagementPermissionModel.shared
    @State private var isCompactSidebarPresented = false
    /// The popover a rail slot opens (and the reveal actions use when the column has no room).
    @State var isCompactInspectorPresented = false
    @State private var inspectorSlots = InspectorSlotsModel()
    /// Companion the user last reopened the inspector beside: it keeps the
    /// column until it closes (`MainShellLayout` `inspectorBesideCompanion`).
    @State var inspectorKeptBeside: ShellCompanion?
    @State var inspectorRevealedFor: String? // `InspectorPresence.manualOpen`: the chat opened by hand under auto
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage(MokunDefaultsKey.shellSidebarWidth) private var sidebarWidthStored = MokunDefaultsKey.Default.shellSidebarWidth
    @AppStorage(MokunDefaultsKey.shellInspectorWidth) private var inspectorWidthStored = MokunDefaultsKey.Default.shellInspectorWidth
    @AppStorage(MokunDefaultsKey.chatCanvasSplitWidth) private var canvasSplitWidthStored = MokunDefaultsKey.Default.chatCanvasSplitWidth
    @AppStorage(MokunDefaultsKey.workspaceEditorSplitWidth) private var editorSplitWidthStored = MokunDefaultsKey.Default.workspaceEditorSplitWidth
    @AppStorage(MokunDefaultsKey.browserSplitWidth) private var browserSplitWidthStored = MokunDefaultsKey.Default.browserSplitWidth
    @AppStorage(MokunDefaultsKey.bottomTerminalVisible) private var isTerminalVisible = MokunDefaultsKey.Default.bottomTerminalVisible

    var body: some View {
        ZStack {
            mainLayout
                .modifier(DesignShellWiring(
                    store: designStore,
                    apiService: apiService,
                    appState: appState,
                    chatProjects: chatProjects,
                    runtimeManager: runtimeManager
                ))
                .modifier(InspectorSlotsHost(model: inspectorSlots, isVisible: showsInspectorSurface))
                .shellBackdrop(isActive: appState.dimsShell)
            ShellModalHost(designStore: designStore)
        }
        .environment(\.proseFace, appState.surfaceMode.proseFace)
        .mokunSheet(isPresented: $appManagementPermission.isPresented) {
            AppManagementPermissionSheet(model: appManagementPermission)
        }
        .mokunSheet(item: mcpTrustSheetBinding) { server in
            mcpTrustSheet(for: server)
        }
        // The one "Open in Design" dialog: every entry (Canvas, file cards, workspace, explorer) sets the request.
        .mokunSheet(item: $designStore.openInDesignRequest) { request in
            OpenInDesignPanel(request: request) { designStore.openInDesignRequest = nil }
                .environment(designStore)
        }
        .modifier(AgentLinkConfirmation(appState: appState, apiService: apiService, runtimeManager: runtimeManager, chatProjects: chatProjects, background: background))
        .modifier(ContentViewBanners(
            appState: appState,
            apiService: apiService,
            runtimeManager: runtimeManager,
            vm: vm
        ))
        .modifier(ContentViewLifecycle(
            appState: appState,
            apiService: apiService,
            mcpProjectTrust: mcpProjectTrust,
            vm: vm,
            isCompactSidebarPresented: $isCompactSidebarPresented,
            onRefreshMcpTrust: refreshMcpProjectTrust,
            onChromeActivity: noteChromeSpawningActivity,
            onDisappear: handleContentDisappear
        ))
        // Settings, skills and MCP act on the open project home's project, else the open chat's: the one place
        // that decides which.
        .onChange(of: paneScope, initial: true) { _, scope in
            apiService.bindProjectScope(scope)
        }
        .modifier(NewChatProjectHost())
        .task {
            weak let owner = appState
            appState.chatProjectSettingsOpener = { [designStore, chatProjects] pane in
                guard let appState = owner, designStore.clientSurface(for: appState.surfaceMode) != .design else { return false }
                ProjectHomeNavigation.openSettings(pane: pane, appState: appState, chatProjects: chatProjects)
                return true
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .mokunShowExplorer)) { _ in
            showExplorerForCurrentWindow()
        }
        .onReceive(NotificationCenter.default.publisher(for: .mokunCreateIncognitoChat)) { _ in
            guard surface.offersIncognito else { return }
            Task { await IncognitoChat.open(incognito: true, apiService: apiService, appState: appState) }
        }
        .onReceive(NotificationCenter.default.publisher(for: .mokunToggleInspector)) { _ in
            toggleInspectorForCurrentWindow()
        }
        .onReceive(NotificationCenter.default.publisher(for: .mokunToggleSidebar)) { _ in
            toggleSidebarForCurrentWindow()
        }
        .onReceive(NotificationCenter.default.publisher(for: .mokunSwitchSurface)) { note in
            guard let next = note.object as? ClientSurface else { return }
            appState.dismissModal()
            selectSurface(next)
        }
    }

    private func handleContentDisappear() {
        vm.cancelPendingWork()
        mcpProjectTrust.cancelPendingWork()
        chatFiles.cancelPendingWork()
    }

    /// Re-list the displayed chat's files when it changes, its transcript
    /// grows, or the runtime reports a disk change. Chat mode only.
    private var chatFilesTrigger: ChatFilesStore.Trigger {
        ChatFilesStore.Trigger(
            sessionId: appState.surfaceMode == .chat ? apiService.displayedSessionId : nil,
            projectRoot: apiService.scope?.workspaceRoot,
            messageCount: apiService.transcriptFacts.messageCount,
            filesRevision: apiService.workspace.filesRevision,
            isConnected: apiService.isConnected
        )
    }

    private func toggleSidebarForCurrentWindow() {
        let width = vm.lastWindowWidth
        if resolveLayout(windowWidth: width).showsLeftSidebar {
            setColumns { $0.sidebar = "hidden" }
        } else if resolveLayout(windowWidth: width, sidebarMode: "auto").showsLeftSidebar {
            setColumns { $0.sidebar = "auto" }
        } else {
            isCompactSidebarPresented = true
        }
    }

    private func noteChromeSpawningActivity() {
        vm.noteChromeSpawningActivity(
            toolCallRecords: apiService.liveTurn.toolCallRecords,
            appManagementPermission: appManagementPermission
        )
    }

    /// The side surface sharing the chat detail (`ShellCompanion.resolve`).
    var activeCompanion: ShellCompanion {
        let sessionId = apiService.displayedSessionId
        return ShellCompanion.resolve(
            designPreviewOpen: isDesignPreviewOpen,
            browserOpen: browserStore.isOpen(for: sessionId),
            canvasVisible: canvasStore.isOpen(for: sessionId),
            editorVisible: appState.surfaceMode == .code && editorStore.isPanelVisible
        )
    }

    /// Code mode always has the explorer; a chat inspector needs evidence of work before auto mode opens it.
    var inspectorHasContent: Bool {
        guard appState.surfaceMode == .chat else { return true }
        return ChatOverviewSources.hasContent(
            facts: apiService.transcriptFacts,
            catalog: chatFiles.catalog(for: apiService)
        )
    }

    /// The Design tab keeps its own column choice (tree open, inspector closed by default); Chat and Code share the app's.
    var surface: ClientSurface { designStore.clientSurface(for: appState.surfaceMode) }
    private var paneScope: ProjectPaneScope {
        let shared = chatProjects.project(with: ChatProject.sharedChatId)
        // The Skills and Connectors pages speak for the app, Memory & search for the shared space, whatever home is open behind them.
        guard appState.visibleChatDestination(designTab: surface == .design)?.speaksForApp != true else { return .app }
        guard !appState.settingsSpeaksForSharedSpace else { return ProjectHomeScope.sharedSpace(shared: shared) }
        // Only an attached code home speaks for its project: an asleep one has no runtime of its own to name.
        if appState.surfaceMode == .code, !appState.presentedModalIsSettings,
           let home = appState.visibleProjectHomeId(designTab: false),
           CodeHomeScope.make(
               root: home, activeRoot: apiService.scope?.workspaceRoot ?? runtimeManager.currentWorkspace?.path,
               isConnected: apiService.isConnected, pooledRoots: []
           ) == .attached {
            return .codeProject
        }
        let design = surface == .design ? designStore.openProject(in: chatProjects.projects) : nil
        let home = appState.visibleProjectHomeId(designTab: surface == .design).flatMap { chatProjects.project(with: $0) }
        return ProjectHomeScope.scope(
            mode: appState.surfaceMode,
            project: ProjectHomeScope.project(design: design, home: home, active: chatProjects.activeProject),
            shared: shared
        )
    }
    /// Tab + project the content column shows (`ShellSurfaceIdentity`).
    private var surfaceIdentity: ShellSurfaceIdentity {
        ShellSurfaceIdentity.resolve(
            surface: surface,
            codeWorkspacePath: appState.lastCodeWorkspacePath,
            chatProjectId: chatProjects.activeProjectId,
            designProjectId: designStore.openProject(in: chatProjects.projects)?.id,
            page: appState.visibleChatDestination(designTab: surface == .design)?.rawValue
        )
    }
    /// The mode switch and the View menu's Show Code / Chat / Design.
    func selectSurface(_ next: ClientSurface) {
        ModeSwitchCoordinator.switchClientSurface(
            to: next,
            design: designStore,
            appState: appState,
            runtimeManager: runtimeManager,
            recentProjects: recentProjects,
            chatProjects: chatProjects
        )
    }
    var columns: ShellColumnModes {
        designStore.columnModes(
            surface: surface,
            app: ShellColumnModes(sidebar: appState.sidebarMode, inspector: appState.inspectorMode)
        )
    }

    func setColumns(_ change: (inout ShellColumnModes) -> Void) {
        var next = columns
        change(&next)
        if surface == .design {
            designStore.setDesignColumns(next)
        } else {
            appState.sidebarMode = next.sidebar
            appState.inspectorMode = next.inspector
        }
    }

    func resolveLayout(
        windowWidth: CGFloat,
        inspectorMode: String? = nil,
        sidebarMode: String? = nil,
        besideCompanion: Bool? = nil,
        companion forced: ShellCompanion? = nil
    ) -> MainShellLayout {
        let companion = forced ?? activeCompanion
        // The preview filling the window takes the design tree with it (the panel collapses in the pane).
        let fills = forced == nil && isDesignPreviewOpen && companion == .browser && designStore.preview.isExpanded
        return MainShellLayout.resolve(
            windowWidth: windowWidth,
            inspectorMode: inspectorMode ?? inspectorEffectiveMode,
            surface: appState.surfaceMode,
            supportsInspector: supportsGenericInspector,
            inspectorHasContent: inspectorHasContent,
            sidebarMode: DesignPageLayout.sidebarMode(sidebarMode ?? columns.sidebar, previewFills: fills),
            detailMinimumWidth: MainShellLayout.minimumDetailWidth,
            sidebarWidth: CGFloat(sidebarWidthStored),
            inspectorWidth: CGFloat(inspectorWidthStored),
            companion: companion,
            companionWidth: DesignTabStore.previewCompanionWidth(
                previewOpen: isDesignPreviewOpen, companion: companion, dragged: designStore.previewWidth
            ) ?? CGFloat(companionWidthStored(for: companion)),
            companionExpanded: isCompanionExpanded(companion),
            companionFocus: appState.companionFocus,
            inspectorBesideCompanion: besideCompanion
                ?? (companion != .none && inspectorKeptBeside == companion),
            sidebarOutranksCompanion: surface == .design
        )
    }

    /// Canvas and browser can fill the detail (full screen); the editor cannot.
    private func isCompanionExpanded(_ companion: ShellCompanion) -> Bool {
        let sessionId = apiService.displayedSessionId
        switch companion {
        case .canvas: return canvasStore.isExpanded(for: sessionId)
        case .browser: return isDesignPreviewOpen ? designStore.preview.isExpanded : browserStore.isExpanded(for: sessionId)
        case .editor, .none: return false
        }
    }

    private func companionWidthStored(for companion: ShellCompanion) -> Double {
        switch companion {
        case .editor: return editorSplitWidthStored
        case .browser: return browserSplitWidthStored
        case .canvas, .none: return canvasSplitWidthStored
        }
    }

    private var mainLayout: some View {
        GeometryReader { proxy in
            let columnLayout = resolveLayout(windowWidth: proxy.size.width)
            let showsRail = railShown(columnShown: columnLayout.showsRightInspector)
            // The rail takes its width off the window before the columns are laid out.
            let shellLayout = showsRail
                ? resolveLayout(windowWidth: proxy.size.width - RightInspectorMetrics.railWidth)
                : columnLayout
            let companion = activeCompanion
            let split = shellLayout.companion
            let sessionId = apiService.displayedSessionId
            let keepCanvasMounted = canvasStore.isOpen(for: sessionId)
            let showsCanvas = companion == .canvas
            // A canvas in front of the design preview leaves the preview where it
            // would be on its own, so its web view neither remounts nor reflows.
            let previewLayout = showsCanvas && isDesignPreviewOpen
                ? resolveLayout(windowWidth: proxy.size.width, companion: .browser)
                : shellLayout
            let sharesDetail = companion != .none
            let detailHidden = sharesDetail && !split.showsChat

            HStack(spacing: 0) {
                if shellLayout.showsLeftSidebar {
                    SidebarView()
                        .padding([.bottom, .leading], ShellCardMetrics.inset)
                        .padding(.top, ShellCardMetrics.top)
                        .frame(width: shellLayout.leftWidth, height: proxy.size.height)
                        .transition(.move(edge: .leading).combined(with: .opacity))
                        .overlay(alignment: .trailing) {
                            ShellColumnResizeHandle(
                                width: $sidebarWidthStored,
                                minimum: MainShellLayout.sidebarWidthRange.minimum,
                                maximum: shellLayout.sidebarDragMaximum(windowWidth: proxy.size.width),
                                standard: MainShellLayout.sidebarWidthRange.standard,
                                growth: .trailing,
                                accessibilityLabel: String(localized: "Resize sidebar")
                            )
                            .offset(x: MainShellLayout.resizeHandleHitWidth / 2)
                        }
                        .zIndex(1)
                }

                // Overlaid, not stacked: a hidden exclusive pane keeps its layout width.
                ZStack(alignment: .topLeading) {
                    ZStack(alignment: .topTrailing) {
                        chatSurface
                            .shellSurfaceTransition(surfaceIdentity)
                            .shellFloatingCard(.sheet)
                            .padding(.top, ShellCardMetrics.top)
                            .padding(.leading, ShellCardMetrics.inset)
                            .padding(.bottom, ShellCardMetrics.inset)
                            // A companion column beside the chat brings the gap to the next column itself.
                            .padding(.trailing, sharesDetail ? 0 : ShellCardMetrics.inset)

                        if runtimeManager.state == .relaunching {
                            let transition: MokunModeTransitionSkeleton.Transition = switch runtimeManager.relaunchTarget {
                            case .project(let name): .project(name)
                            case .surface(let mode): .surface(mode)
                            case nil: .surface(appState.surfaceMode)
                            }
                            MokunModeTransitionSkeleton(transition: transition)
                                .padding(.top, MainShellLayout.titlebarHeight)
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .transition(.opacity)
                                .allowsHitTesting(false)
                        }
                    }
                    .frame(width: sharesDetail ? split.chatLayoutWidth : shellLayout.middleWidth, height: proxy.size.height)
                    .opacity(detailHidden ? 0 : 1)
                    .allowsHitTesting(!detailHidden)
                    .accessibilityHidden(detailHidden)
                    // No clip: the transcript scroll view clips itself, and a column clip cut the composer's
                    // shadow at the companion's edge.
                    .animation(MokunMotion.standard, value: runtimeManager.state)
                    .frame(maxWidth: .infinity, alignment: .leading)

                    if keepCanvasMounted {
                        ChatCanvasPane(
                            isEffectivelyExpanded: showsCanvas && split.presentation == .exclusive,
                            allowsSplit: split.allowsSplit,
                            isShown: showsCanvas && split.showsCompanion
                        )
                        .shellCompanionColumn(
                            width: showsCanvas ? split.companionLayoutWidth : 0,
                            height: proxy.size.height,
                            isShown: showsCanvas && split.showsCompanion,
                            handle: showsCanvas && split.presentation == .split
                                ? ShellColumnResizeHandle(
                                    width: $canvasSplitWidthStored,
                                    minimum: ShellCompanion.canvas.minimumWidth,
                                    maximum: shellLayout.companionDragMaximum(for: .canvas),
                                    standard: ShellCompanion.canvas.standardWidth,
                                    growth: .leading,
                                    accessibilityLabel: String(localized: "Resize canvas")
                                ) : nil
                        )
                    }

                    if isDesignPreviewOpen, let project = designStore.openProject(in: chatProjects.projects) {
                        DesignPreviewColumn(
                            shellLayout: previewLayout,
                            height: proxy.size.height,
                            width: designStore.previewWidthBinding(previewLayout.companion),
                            isCovered: showsCanvas,
                            project: project,
                            projects: chatProjects
                        )
                    } else if companion == .browser {
                        BrowserCompanionColumn(
                            shellLayout: shellLayout,
                            height: proxy.size.height,
                            width: $browserSplitWidthStored
                        )
                    } else if companion == .editor {
                        EditorCompanionColumn(
                            shellLayout: shellLayout,
                            height: proxy.size.height,
                            width: $editorSplitWidthStored
                        )
                    }
                }
                .frame(width: shellLayout.middleWidth, height: proxy.size.height)
                .environment(\.shellWindowAxisOffset, shellLayout.windowAxisOffset)
                .environment(\.shellChatColumnWidth, sharesDetail ? split.chatLayoutWidth - ShellCardMetrics.inset : nil)

                if shellLayout.showsRightInspector {
                    // No clipping: the card clips its own content and its shadow may spill.
                    RightInspectorView()
                        .frame(width: shellLayout.inspectorWidth, height: proxy.size.height)
                        .transition(.move(edge: .trailing).combined(with: .opacity))
                        .overlay(alignment: .leading) {
                            ShellColumnResizeHandle(
                                width: $inspectorWidthStored,
                                minimum: MainShellLayout.inspectorWidthRange.minimum,
                                maximum: shellLayout.inspectorDragMaximum(windowWidth: proxy.size.width),
                                standard: MainShellLayout.inspectorWidthRange.standard,
                                growth: .leading,
                                accessibilityLabel: String(localized: "Resize inspector")
                            )
                            .offset(x: -MainShellLayout.resizeHandleHitWidth / 2)
                        }
                } else if showsRail {
                    InspectorRailHost(isPopoverPresented: $isCompactInspectorPresented, windowHeight: proxy.size.height)
                        .frame(width: RightInspectorMetrics.railWidth, height: proxy.size.height)
                        .transition(.move(edge: .trailing).combined(with: .opacity))
                }
            }
            .frame(width: proxy.size.width, height: proxy.size.height, alignment: .leading)
            // Centered on the window, never on a column: opening the sidebar,
            // inspector, Canvas or browser leaves the mode switch in place.
            .overlay(alignment: .top) {
                titlebarCenterAndTrailing(shellLayout: shellLayout, split: split, companion: companion)
            }
            .overlay(alignment: .topLeading) {
                ShellTitlebarButton(
                    systemImage: "sidebar.leading",
                    help: shellLayout.showsLeftSidebar ? String(localized: "Hide sidebar") : String(localized: "Show sidebar")
                ) {
                    toggleSidebarForCurrentWindow()
                }
                .padding(.leading, ShellTitlebarMetrics.sidebarToggleLeading)
                .padding(.top, ShellTitlebarMetrics.buttonTop)
                .popover(isPresented: $isCompactSidebarPresented, arrowEdge: .top) {
                    SidebarView()
                        .id("compact-navigation-sidebar")
                        .frame(
                            width: MainShellLayout.sidebarWidthRange.standard,
                            height: MainShellLayout.compactPanelHeight(windowHeight: proxy.size.height)
                        )
                }
            }
            .animation(ShellMotion.columns(reduceMotion: reduceMotion), value: companion)
            .animation(ShellMotion.columns(reduceMotion: reduceMotion), value: shellLayout.showsLeftSidebar)
            .animation(ShellMotion.columns(reduceMotion: reduceMotion), value: shellLayout.showsRightInspector)
            .animation(ShellMotion.columns(reduceMotion: reduceMotion), value: split.presentation)
            .onAppear {
                vm.updateWindowWidth(proxy.size.width)
            }
            .onChange(of: proxy.size.width) { _, newWidth in
                vm.updateWindowWidth(newWidth)
            }
            .onChange(of: companion) { _, next in
                if next != .none { appState.companionFocus = .companion }
                // A closed or swapped companion retires the inspector again next time.
                if inspectorKeptBeside != next { inspectorKeptBeside = nil }
            }
            .onChange(of: canvasStore.pinPath(for: sessionId)) { _, _ in
                appState.companionFocus = .companion
            }
            // One slot, the file asked for last wins: opening a file closes the Canvas
            // a code session opened earlier (its pin stays; "Open in Canvas" brings it back).
            .onChange(of: editorStore.openRevision) { _, _ in
                if appState.surfaceMode == .code { canvasStore.close(sessionId: apiService.displayedSessionId) }
            }
            .onChange(of: apiService.displayedSessionId) { _, _ in
                isCompactSidebarPresented = false
                inspectorRevealedFor = nil
            }
            // The agent opened a page while the pane was hidden: show it.
            // Keyed with the chat too: a new chat's id can appear after its first reveal.
            .onChange(of: BrowserRevealKey(sessionId: apiService.displayedSessionId, seq: apiService.workspace.browserPane?.revealSeq), initial: true) { _, key in
                browserStore.observeReveal(key.seq, sessionId: key.sessionId, agentRunning: apiService.currentState?.isLoading == true)
            }
            .onChange(of: chatFilesTrigger, initial: true) { _, trigger in
                chatFiles.update(trigger, provider: apiService)
            }
            // Project writes (ours, the companion's, Tauri's) broadcast a session-list update.
            .onChange(of: apiService.sessionListUpdateCount) { _, _ in
                Task { await chatProjects.refresh() }
            }
            .onChange(of: appState.surfaceMode) { _, _ in
                isCompactSidebarPresented = false
                isCompactInspectorPresented = false
            }
            .onChange(of: shellLayout.showsLeftSidebar) { _, isVisible in
                if isVisible { isCompactSidebarPresented = false }
            }
            .onChange(of: shellLayout.showsRightInspector) { _, isVisible in
                if isVisible { isCompactInspectorPresented = false }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .ignoresSafeArea(.container, edges: .top)
        .overlay {
            ZStack {
                if appState.presentedModal == nil,
                   canvasStore.isExpanded(for: apiService.displayedSessionId) {
                    Button("") {
                        canvasStore.setExpanded(false, sessionId: apiService.displayedSessionId)
                    }
                    .keyboardShortcut(.escape, modifiers: [])
                }
            }
            .mokunShortcutCarrier()
        }
    }

    private var chatSurface: some View {
        Group {
            // The one chat identity — mounted across Chat, Code AND
            // Design so its scroll, composer draft and timeline
            // survive tab switches. The Design overview and Projects /
            // Library pages cover it like any overlay.
            let overviewDue = designStore.isOverviewDue(
                mode: appState.surfaceMode,
                projects: chatProjects.projects
            )
            let destination = appState.visibleChatDestination(designTab: surface == .design)
            let covered = overviewDue || destination != nil
            VStack(spacing: 0) {
                if isDesignPreviewOpen {
                    DesignProjectHeader()
                }
                if !covered {
                    // An empty incognito chat explains itself in its empty state at the normal chat's
                    // position; the chip joins once there is a conversation, so nothing says it twice.
                    if surface.offersIncognito && apiService.scope?.incognito == true
                        && (apiService.transcriptFacts.hasConversation || apiService.currentState?.generating == true) {
                        IncognitoLeaveButton()
                            .padding(.top, 20)
                            .padding(.bottom, 6)
                            .windowAxisCentered()
                    }
                    AgentRunNoticeHost()
                }
                ChatView()
                    .environment(\.designProjectChat, isDesignPreviewOpen)
                    .environment(\.composerProfile, isDesignPreviewOpen ? .design : .standard)
                    .background(alignment: .bottom) {
                        ShellWash.conversation.offset(y: 12)
                    }
                    .opacity(covered ? 0 : 1)
                    .allowsHitTesting(!covered)
                    .accessibilityHidden(covered)
            }
            if overviewDue {
                DesignOverviewView()
            } else if let destination {
                ChatDestinationPage(destination: destination)
            }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    // Only the content column fades: sidebar, titlebar and the
    // companion slot (live web views) stay put.
    }

    /// Widest form first: the trailing group may only use the room beside the
    /// centered mode switcher, so it sheds its labels before the switcher does.
    private func titlebarCenterAndTrailing(shellLayout: MainShellLayout, split: ShellCompanionLayout, companion: ShellCompanion) -> some View {
        ViewThatFits(in: .horizontal) {
            titlebarRow(shellLayout: shellLayout, split: split, companion: companion, compactFocus: false, compactModes: false)
            titlebarRow(shellLayout: shellLayout, split: split, companion: companion, compactFocus: true, compactModes: false)
            titlebarRow(shellLayout: shellLayout, split: split, companion: companion, compactFocus: true, compactModes: true)
        }
    }

    private func titlebarRow(
        shellLayout: MainShellLayout, split: ShellCompanionLayout, companion: ShellCompanion,
        compactFocus: Bool, compactModes: Bool
    ) -> some View {
        ShellTitlebarLayout {
            MokunModeSwitcher(selected: surface, iconOnly: compactModes) { selectSurface($0) }
            titlebarTrailing(shellLayout: shellLayout, split: split, companion: companion, compactFocus: compactFocus)
        }
    }

    /// The companion focus switch, then the quiet view group: browser, terminal, inspector.
    private func titlebarTrailing(
        shellLayout: MainShellLayout, split: ShellCompanionLayout, companion: ShellCompanion, compactFocus: Bool
    ) -> some View {
        let showsPanelToggle = supportsGenericInspector
        let showsTerminal = appState.surfaceMode.capabilities.showsTerminal
        return HStack(spacing: 8) {
            if split.presentation == .exclusive && !split.allowsSplit {
                ShellCompanionFocusSwitch(
                    companion: companion,
                    focus: split.showsChat ? .chat : .companion,
                    iconOnly: compactFocus
                ) { focus in
                    appState.companionFocus = focus
                }
            }
            if surface.showsBrowserToggle || showsTerminal || showsPanelToggle {
                ShellViewGroup {
                    if surface.showsBrowserToggle {
                        BrowserTitlebarToggle()
                    }
                    if showsTerminal {
                        ShellViewSegment(
                            systemImage: "terminal",
                            help: isTerminalVisible ? String(localized: "Hide terminal") : String(localized: "Show terminal"),
                            isSelected: isTerminalVisible
                        ) {
                            isTerminalVisible.toggle()
                        }
                    }
                    if supportsGenericInspector {
                        ShellViewSegment(
                            systemImage: "sidebar.trailing",
                            help: inspectorToggleHelp(columnShown: shellLayout.showsRightInspector),
                            isSelected: shellLayout.showsRightInspector
                        ) {
                            toggleInspectorForCurrentWindow()
                        }
                    }
                }
            }
        }
        .padding(.trailing, ShellTitlebarMetrics.trailingInset)
        .frame(height: MainShellLayout.titlebarHeight)
    }

    var isDesignPreviewOpen: Bool {
        designStore.isPreviewOpen(mode: appState.surfaceMode, projects: chatProjects.projects)
    }

}
