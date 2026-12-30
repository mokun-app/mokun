import SwiftUI

struct RightInspectorView: View {
    enum Presentation {
        /// Shell column: a rounded card floating below the titlebar.
        case card
        /// Compact popover: the popover is the container.
        case popover
    }

    var presentation: Presentation = .card

    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChatCanvasStore.self) private var canvasStore
    @Environment(ChatFilesStore.self) private var chatFiles
    @Environment(MokunAppState.self) private var appState
    @Environment(InspectorSlotsModel.self) private var slotsModel

    @AppStorage(MokunDefaultsKey.rightInspectorSelectedTab) private var selectedTabRaw = MokunDefaultsKey.Default.rightInspectorSelectedTab

    // Unread dot + Canvas auto-pin: the files the user has already seen and the
    // HTML already known, both baselined per displayed session (see `ChatFilesSignal`).
    @State private var seenFileIds: Set<String> = []
    @State private var knownHtmlArtifactIds: Set<String> = []
    @State private var fileBaselineKey: String?

    private var fileCatalog: ChatFileCatalog { chatFiles.catalog(for: apiService) }

    private var slots: [InspectorSlot] { slotsModel.slots(api: apiService, mode: appState.surfaceMode) }

    private var selectedTab: Binding<InspectorTab> {
        Binding(
            get: { InspectorTab.resolve(stored: selectedTabRaw, mode: appState.surfaceMode, enabled: InspectorSlot.enabledTabs(slots)) },
            set: { selectedTabRaw = $0.rawValue }
        )
    }

    private var filesSignal: ChatFilesSignal {
        ChatFilesSignal(
            sessionId: apiService.displayedSessionId,
            listingLoaded: chatFiles.hasListing(for: apiService.displayedSessionId),
            catalog: fileCatalog
        )
    }

    private var hasUnseenFiles: Bool {
        !filesSignal.generatedIds.subtracting(seenFileIds).isEmpty
    }

    private var inspectorTabSignal: InspectorTabSignal {
        InspectorTabSignal(
            workspaceRoot: apiService.scope?.workspaceRoot,
            workingFolder: apiService.scope?.workingFolder,
            sessionId: apiService.displayedSessionId,
            messageCount: apiService.transcriptFacts.messageCount,
            surfaceMode: appState.surfaceMode,
            enabledSlots: InspectorSlot.enabledTabs(slots)
        )
    }

    var body: some View {
        inspectorColumn
            .onAppear {
                appState.isInspectorOnScreen = true
                bootstrapInspector()
            }
            .onDisappear { appState.isInspectorOnScreen = false }
            .onChange(of: inspectorTabSignal) { _, _ in
                reconcileSelectedTab()
            }
            .onChange(of: selectedTabRaw) { _, _ in
                markFilesSeenIfViewing()
            }
            .onChange(of: filesSignal) { _, next in
                handleFilesSignalChange(next)
            }
            .onReceive(NotificationCenter.default.publisher(for: .mokunPinCanvasArtifact)) { note in
                pinCanvas(from: note)
            }
    }

    private var inspectorColumn: some View {
        VStack(spacing: 0) {
            header
            divider

            Group {
                switch selectedTab.wrappedValue {
                case .folder where appState.surfaceMode == .chat:
                    InspectorFilesPanel(workspaceRoot: apiService.scope?.workingFolder, profile: .workingFolder)
                case .folder:
                    let files = appState.shownFiles(of: apiService.scope)
                    InspectorFilesPanel(workspaceRoot: files?.root, profile: files?.profile ?? .workspace)
                case .changes:
                    WorkspaceChangesPanel(workspaceRoot: appState.shownFiles(of: apiService.scope)?.root)
                case .agents:
                    InspectorAgentsPanel()
                case .background:
                    InspectorBackgroundPanel(model: slotsModel.background)
                case .overview:
                    ChatOverviewPanel()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        }
        .padding(.top, RightInspectorMetrics.cardContentTopInset)
        .frame(maxHeight: .infinity, alignment: .top)
        .modifier(InspectorContainerChrome(presentation: presentation))
    }

    private var header: some View {
        InspectorHeader(
            slots: slots,
            selected: selectedTab.wrappedValue,
            showsUnreadDot: hasUnseenFiles
        ) { selectedTab.wrappedValue = $0 }
    }

    /// Flat on the ground the column has no rule under its header; the line keeps its place so the header
    /// still lines up with a companion card's.
    private var divider: some View {
        MokunDivider(strength: .section)
            .opacity(presentation == .card ? 0 : 1)
    }

    private func bootstrapInspector() {
        reconcileSelectedTab()
        handleFilesSignalChange(filesSignal)
    }

    private func pinCanvas(from note: Notification) {
        guard appState.surfaceMode == .chat else { return }
        guard let path = note.userInfo?["path"] as? String, !path.isEmpty else { return }
        let sessionId = (note.userInfo?["sessionId"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            ?? apiService.displayedSessionId
        canvasStore.open(path: path, sessionId: sessionId)
        selectedTabRaw = InspectorTab.overview.rawValue
        reconcileSelectedTab()
    }

    /// Only a pre-unification name is rewritten. A pick that is not enabled yet (Changes, Background arrive
    /// asynchronously) stays stored; `selectedTab` resolves what shows meanwhile.
    private func reconcileSelectedTab() {
        if let migrated = InspectorTab.migratedStored(selectedTabRaw) {
            selectedTabRaw = migrated
        }
    }

    /// One handler for the unread dot and the Canvas auto-pin, so a session
    /// switch always re-baselines BEFORE anything is diffed: the files of the
    /// newly shown chat — or the older files its first listing adds — are never
    /// "new" and never auto-pinned.
    private func handleFilesSignalChange(_ signal: ChatFilesSignal) {
        if fileBaselineKey != signal.baselineKey {
            fileBaselineKey = signal.baselineKey
            seenFileIds = signal.generatedIds
            knownHtmlArtifactIds = signal.createdHtmlIds
            reconcileSelectedTab()
            return
        }
        markFilesSeenIfViewing()
        autoPinNewHtmlArtifacts(signal.createdHtmlIds)
        reconcileSelectedTab()
    }

    private func markFilesSeenIfViewing() {
        guard selectedTab.wrappedValue == .overview else { return }
        let ids = filesSignal.generatedIds
        if seenFileIds != ids {
            seenFileIds = ids
        }
    }

    private func autoPinNewHtmlArtifacts(_ ids: Set<String>) {
        let newIds = ids.subtracting(knownHtmlArtifactIds)
        knownHtmlArtifactIds = ids
        guard appState.surfaceMode == .chat, !newIds.isEmpty else { return }
        // "Newest" by file modification date — a path sort opened an arbitrary
        // (lexicographically last) artifact when several HTML files landed in
        // one turn.
        let newest = newIds
            .compactMap { path -> (modified: Date, path: String)? in
                let values = try? URL(fileURLWithPath: path)
                    .resourceValues(forKeys: [.contentModificationDateKey])
                return values?.contentModificationDate.map { ($0, path) }
            }
            .max { $0.modified < $1.modified }?
            .path
        guard let newest else { return }
        canvasStore.open(path: newest, sessionId: apiService.displayedSessionId, takesFocus: false)
    }
}

/// Front shell card (shell column) vs flush (popover) container for the inspector.
private struct InspectorContainerChrome: ViewModifier {
    let presentation: RightInspectorView.Presentation

    func body(content: Content) -> some View {
        switch presentation {
        case .popover:
            content.background(MokunTheme.sidebarBackground.ignoresSafeArea(edges: [.top, .bottom]))
        case .card:
            content
                .padding(.top, ShellCardMetrics.top)
                .padding(.trailing, ShellCardMetrics.inset)
                .padding(.bottom, ShellCardMetrics.inset)
        }
    }
}

private struct InspectorTabSignal: Equatable {
    var workspaceRoot: String?
    var workingFolder: String?
    var sessionId: String?
    var messageCount: Int
    var surfaceMode: MokunSurfaceMode
    var enabledSlots: Set<InspectorTab>
}

/// What the unread dot and the Canvas auto-pin diff, keyed by the displayed
/// session and whether its runtime listing has arrived (`baselineKey`).
struct ChatFilesSignal: Equatable {
    var baselineKey: String
    var generatedIds: Set<String>
    var createdHtmlIds: Set<String>

    init(sessionId: String?, listingLoaded: Bool, catalog: ChatFileCatalog) {
        baselineKey = "\(sessionId ?? "")|\(listingLoaded ? "listed" : "transcript")"
        generatedIds = catalog.generatedIds
        createdHtmlIds = Set(catalog.createdHTML.map(\.id))
    }
}
