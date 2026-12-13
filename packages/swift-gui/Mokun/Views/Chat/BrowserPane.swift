import AppKit
import SwiftUI

/// Browser companion pane: the agent's page for this chat, as a live
/// screencast the user can also drive. Chrome mirrors `ChatCanvasPane`
/// (paper card, icon tile header, hairline, page area).
struct BrowserPane: View {
    /// The pane is on screen (not merely mounted behind the chat).
    let isVisible: Bool
    /// The pane fills the detail (full screen or too narrow to split).
    var isEffectivelyExpanded = false
    /// Chat + browser fit side by side — the only case full screen means anything.
    var allowsSplit = true

    @Environment(MokunAPIService.self) private var apiService
    @Environment(BrowserPaneStore.self) var store
    @Environment(\.displayScale) private var displayScale
    @State var urlText = ""
    @FocusState var urlFieldFocused: Bool
    /// The agent cursor's playback, and the dock's measured size.
    @State var cursor = BrowserAgentCursorModel()
    @State var dockSize: CGSize = .zero
    @State var downloadsPresented = false
    @State var confirmingSignOut = false
    @State var recordingSheetPresented = false
    @State var beforeAfter = BrowserBeforeAfterModel()
    @State var beforeAfterPresented = false
    /// The page area's size (the frame is drawn aspect-fit inside it).
    @State var pageAreaSize: CGSize = .zero

    var sessionId: String? { apiService.displayedSessionId }

    /// The frame read's state is fresher than the throttled wire scalar.
    var paneState: BrowserPaneState? {
        if store.frameSessionId == sessionId, let polled = store.polledState { return polled }
        return apiService.workspace.browserPane
    }

    var body: some View {
        VStack(spacing: 0) {
            header
                .zIndex(2)
            if let tabs = paneState?.tabs, !tabs.isEmpty {
                BrowserTabStrip(
                    tabs: tabs,
                    onSelect: { tab in
                        guard !tab.active else { return }
                        store.navigate(action: "selectTab", tabId: tab.id, sessionId: sessionId)
                    },
                    onClose: { tab in store.navigate(action: "closeTab", tabId: tab.id, sessionId: sessionId) },
                    onNewTab: newTab,
                    agentTabId: paneState?.agentActing == true ? paneState?.agentTabId : nil
                )
            }
            MokunDivider(strength: .section)
            if store.tools.isFinding {
                BrowserFindBar(tools: store.tools, sessionId: sessionId)
            }
            if let emulation = paneState?.emulation {
                BrowserEmulationBar(emulation: emulation) {
                    store.navigate(action: "resetEmulation", sessionId: sessionId)
                }
            }
            // An overlay takes no part in sizing: the page's frame, the NSView surface or the launchpad can
            // never make the pane larger than the room its column gives it.
            Color.clear
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .overlay { pageArea.frame(maxWidth: .infinity, maxHeight: .infinity) }
                .background(MokunTheme.windowBackground)
        }
        .shellFloatingCard(.paper)
        .padding(.horizontal, ShellCardMetrics.inset)
        .padding(.top, ShellCardMetrics.top)
        .padding(.bottom, ShellCardMetrics.inset + ShellCardMetrics.backDepthInset)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(BrowserWindowWatchProbe { store.setWindowWatching($0) })
        .onAppear { showPane(isVisible, sessionId: sessionId) }
        .onChange(of: isVisible) { _, visible in showPane(visible, sessionId: sessionId) }
        .onChange(of: sessionId) { _, next in showPane(isVisible, sessionId: next) }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            if isVisible { store.launchpad.refresh(sessionId: sessionId) }
        }
        .onDisappear {
            store.cancelPendingWork()
            store.cookieImport.cancelPendingWork()
        }
        .onChange(of: cookieOfferKey, initial: true) {
            store.cookieImport.observeOffer(paneState?.cookieImport, paneVisible: isVisible, sessionId: sessionId)
        }
        .mokunSheet(isPresented: cookieSheetPresented) {
            BrowserCookieImportSheet(store: store.cookieImport) {
                // The open page picks up the new sign-ins.
                if paneState != nil { store.navigate(action: "reload", sessionId: sessionId) }
            }
        }
        .mokunAlert(
            "Sign out of all websites in Mokun's browser?", action: .browserSignOut,
            isPresented: $confirmingSignOut
        ) {
            Button("Sign out", role: .destructive) { signOutEverywhere() }
        } message: {
            Text("Imported and new sign-ins are removed from every chat's browser.")
        }
        .onChange(of: devtoolsKey, initial: true) { store.devtools.sync(devtoolsKey) }
        .onChange(of: paneState?.url, initial: true) { _, url in
            if !urlFieldFocused { urlText = url ?? "" }
        }
        .onExitCommand {
            if cancelPromptOrPicking() { return }
            if store.isExpanded(for: sessionId) {
                store.setExpanded(false, sessionId: sessionId)
            } else {
                store.close(sessionId: sessionId)
            }
        }
    }

    /// Escape answers the page prompt or ends picking first — also while the
    /// page has keyboard focus. False when neither is up.
    private func cancelPromptOrPicking() -> Bool {
        if paneState?.certificate != nil {
            store.navigate(action: "dismissWarning", sessionId: sessionId)
            return true
        }
        if let prompt = store.visiblePrompt(paneState?.prompt) {
            store.answerPrompt(prompt, accept: false, sessionId: sessionId)
            return true
        }
        if store.isPicking {
            store.setPicking(false, sessionId: sessionId)
            return true
        }
        if store.isMarkingArea {
            store.setMarkingArea(false, sessionId: sessionId)
            return true
        }
        return false
    }

    private var devtoolsKey: BrowserDevtoolsStore.ReadKey? {
        store.devtoolsKey(paneState, sessionId: sessionId)
    }

    /// The runtime's offer, re-checked whenever it, visibility or the chat changes.
    private var cookieOfferKey: String {
        "\(paneState?.cookieImport ?? "")|\(isVisible)|\(sessionId ?? "")"
    }

    private var cookieSheetPresented: Binding<Bool> {
        Binding(
            get: { store.cookieImport.isPresented },
            set: { presented in if !presented { store.cookieImport.close() } }
        )
    }

    private func signOutEverywhere() {
        Task {
            if let failure = await store.cookieImport.signOutEverywhere(sessionId: sessionId) {
                store.lastError = failure
            } else if paneState != nil {
                store.navigate(action: "reload", sessionId: sessionId)
            }
        }
    }

    /// Opens the before / after sheet and asks the runtime for the comparison.
    func openBeforeAfter() {
        beforeAfterPresented = true
        let sessionId = sessionId
        Task { await beforeAfter.load(client: apiService, sessionId: sessionId) }
    }

    /// A blank tab; the address field takes focus for its URL.
    func newTab() {
        store.navigate(action: "newTab", sessionId: sessionId)
        urlText = ""
        urlFieldFocused = true
    }

    func submitURL(_ address: String) {
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        urlText = trimmed
        store.navigate(url: trimmed, sessionId: sessionId)
        urlFieldFocused = false
    }

    /// Stop ends the chat's run, which is how the user takes the page back.
    func stopAgent() {
        Task {
            do { _ = try await apiService.cancelGeneration() } catch {
                store.lastError = String(localized: "Could not stop the agent — \(error.localizedDescription)")
            }
        }
    }

    private func perform(_ shortcut: BrowserPaneShortcut) {
        switch shortcut {
        case .focusAddress, .leaveToChrome: urlFieldFocused = true
        case .reload: store.navigate(action: "reload", sessionId: sessionId)
        case .back where paneState?.canGoBack == true: store.navigate(action: "back", sessionId: sessionId)
        case .forward where paneState?.canGoForward == true: store.navigate(action: "forward", sessionId: sessionId)
        case .find: store.tools.openFind()
        case .zoomIn: store.tools.setZoom(BrowserPaneZoom.next(from: paneState?.zoom ?? 1, direction: 1), sessionId: sessionId)
        case .zoomOut: store.tools.setZoom(BrowserPaneZoom.next(from: paneState?.zoom ?? 1, direction: -1), sessionId: sessionId)
        case .zoomReset: store.tools.setZoom(1, sessionId: sessionId)
        case .toggleDevtools where paneState != nil: store.devtools.toggle()
        case .back, .forward, .toggleDevtools: break
        }
    }

    /// Shows or hides the pane's page loop; a pane that appears asks for its start page once.
    private func showPane(_ visible: Bool, sessionId: String?) {
        store.setVisible(visible, sessionId: sessionId)
        if visible { store.launchpad.refresh(sessionId: sessionId) }
    }

    // MARK: Page

    /// A tab without a page to wait for: no address, or the blank page.
    nonisolated static func isBlank(_ url: String) -> Bool {
        let trimmed = url.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty || trimmed == "about:blank"
    }

    /// The drawer lies over the page; the page area keeps its size.
    private var devtoolsShown: Bool { store.devtools.isOpen && paneState != nil }

    private var promptDimsPage: Bool {
        guard store.frameSessionId == sessionId, let prompt = store.visiblePrompt(paneState?.prompt) else { return false }
        return BrowserPanePromptOverlay.dimsPage(prompt)
    }

    @ViewBuilder
    private var pageArea: some View {
        ZStack(alignment: .bottom) {
            ZStack(alignment: .bottom) {
                if BrowserLaunchpadPolicy.showsLaunchpad(paneState) {
                    BrowserLaunchpadView(
                        store: store.launchpad, sessionId: sessionId,
                        onOpen: { url in store.navigate(url: url, sessionId: sessionId) },
                        onFocusAddress: { urlFieldFocused = true })
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if paneState != nil, store.frameSessionId == sessionId, store.hasFrame {
                    BrowserFrameImage(title: paneState?.title ?? String(localized: "Web page"))
                    if store.frameIsLive {
                        BrowserPageSurface(
                            frameSize: store.frameSize,
                            mode: store.isMarkingArea ? .area : (store.isPicking ? .element : .page),
                            title: paneState?.title ?? "",
                            onEscape: cancelPromptOrPicking,
                            onShortcut: perform,
                            onArea: { store.pickArea($0, sessionId: sessionId) }
                        ) { input in store.send(input) }
                    }
                } else {
                    MokunSpinner()
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                if paneState?.activeTabCrashed == true {
                    BrowserCrashedView { store.navigate(action: "reload", sessionId: sessionId) }
                } else if let loadError = paneState?.loadError, paneState?.certificate == nil {
                    BrowserLoadErrorView(
                        error: loadError,
                        restart: store.taskRestart,
                        onRestart: {
                            guard let task = loadError.task else { return }
                            store.taskRestart.restart(taskId: task.taskId, pageURL: loadError.url, sessionId: sessionId) {
                                store.navigate(action: "reload", sessionId: sessionId)
                            }
                        },
                        onRetry: { store.navigate(action: "reload", sessionId: sessionId) }
                    )
                }
                if let certificate = paneState?.certificate {
                    BrowserPaneCertificateWarning(
                        certificate: certificate,
                        onBack: { store.navigate(action: "dismissWarning", sessionId: sessionId) },
                        onProceed: { store.navigate(action: "proceedUnsafe", sessionId: sessionId) }
                    )
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                agentCursorLayer
                captions
                    .padding(.bottom, 12 + (devtoolsShown ? BrowserDevtoolsDrawer.height : 0))
            }
            .shellBackdrop(isActive: promptDimsPage)
            .clipped()
            agentDock
            if let prompt = store.visiblePrompt(paneState?.prompt), store.frameSessionId == sessionId {
                BrowserPanePromptOverlay(
                    prompt: prompt,
                    imageRect: BrowserPaneGeometry.imageRect(container: pageAreaSize, imageSize: store.frameSize),
                    viewport: store.frameSize,
                    pageURL: paneState.flatMap { URL(string: $0.url) },
                    canImportSignIns: paneState?.cookieImport != nil,
                    onAnswer: { accept, value, index, files in
                        store.answerPrompt(
                            prompt, accept: accept, value: value, index: index, files: files, sessionId: sessionId
                        )
                    },
                    onImportSignIns: { store.cookieImport.present(sessionId: sessionId) },
                    onCredentials: { username, password in
                        store.answerPrompt(
                            prompt, accept: true, credentials: (username, password), sessionId: sessionId
                        )
                    }
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .id(prompt.id)
            }
            if devtoolsShown {
                BrowserDevtoolsDrawer(store: store.devtools) {
                    store.attachDevtoolsRow($0, sessionId: sessionId)
                }
                .contentShape(Rectangle())
            }
        }
        .onGeometryChange(for: CGSize.self) { $0.size } action: { size in
            pageAreaSize = size
            store.resize(to: size, backingScale: displayScale)
        }
        .modifier(BrowserAgentPlaybackDriver(
            model: cursor, intent: paneState?.agentIntent, paused: paneState?.userDriving == true,
            geometry: agentGeometry, sessionId: sessionId))
    }

    @ViewBuilder
    private var captions: some View {
        VStack(spacing: 6) {
            if store.isPicking {
                captionPill(String(localized: "Click an element to reference it in the chat · Esc cancels"), tint: MokunTheme.accent)
                    .transition(.opacity)
            }
            if store.isMarkingArea {
                captionPill(String(localized: "Drag over the page to mark an area · Esc cancels"), tint: MokunTheme.accent)
                    .transition(.opacity)
            }
            if let error = store.lastError, paneState?.certificate == nil {
                captionPill(error, tint: MokunTheme.danger)
                    .mokunTapAction(takesFocus: false) { store.lastError = nil }
            }
        }
        .animation(MokunMotion.standard, value: store.isPicking)
    }

    private func captionPill(_ text: String, tint: Color) -> some View {
        Text(text)
            .font(MokunType.chrome(MokunType.caption, weight: .medium))
            .foregroundStyle(tint)
            .lineLimit(2)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(
                Capsule()
                    .fill(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid))
                    .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 8, y: 3)
            )
            .overlay(Capsule().stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .padding(.horizontal, 16)
            .allowsHitTesting(tint == MokunTheme.danger)
    }
}
