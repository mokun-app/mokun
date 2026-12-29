import AppKit
import MokunGUIKit
import SwiftUI

struct ChatCanvasPane: View {
    var isEffectivelyExpanded: Bool = false
    var allowsSplit: Bool = true
    /// The column is on screen (it stays mounted while covered): only then do the menu's zoom and undo reach its page.
    var isShown = true

    @Environment(ChatCanvasStore.self) var canvasStore
    @Environment(ChatFilesStore.self) private var chatFiles
    @Environment(MokunAPIService.self) var apiService
    @Environment(DesignViewerFocus.self) private var viewers
    @Environment(DesignTabStore.self) var designStore: DesignTabStore?
    @Environment(MokunAppState.self) var appState
    /// Why the last pick failed (a refused element, a reference the runtime did not take).
    @State var pickError: String?
    @State private var diskRevision = 0
    @State private var sourceText: String?
    /// Path whose source `sourceText` holds (or is loading) — a load for a
    /// previous pin never lands on the current one.
    @State private var sourcePath: String?
    @State private var loadError: String?
    /// The header's width, which the `canvas.page` bar folds its buttons by; nil until measured.
    @State var headerWidth: Double?
    /// "What changed" instead of the file — per pin, off when the pin changes.
    @State var showingChanges = false
    /// The export formats the runtime lists for the pages of this chat (and the pages it flags for Design).
    @State private var revisions = ChatPageRevisionStore()
    /// The page view's host: deck position, film and zoom of the page on screen.
    @State var pageHost = DesignPreviewHost()
    @State private var memo = CanvasPinMemo()
    @State var exporter = ChatCanvasExporter()
    /// Comment pins, Improve and earlier versions of the page (the Design preview's own stores).
    @State var design = ChatCanvasDesign()
    /// What the runtime says the pinned page is (`canvasPageKind`); read again when the file changes or a run starts or ends.
    @State var pageFacts: CanvasPageFacts?
    /// "Compare with the running app" of a code mockup: its panel takes the page's place while it is open.
    @State var compare = CanvasCompareModel()

    /// The displayed (focused) session — the canvas follows the chat on screen.
    var state: AgentState? { apiService.currentState }
    var sessionId: String? { state?.sessionId }

    /// A finished run is what raises a page's run count or lists a new page; only a pinned page asks.
    private struct RevisionKey: Hashable {
        let sessionId: String?
        let isGenerating: Bool
        let listsPage: Bool
    }

    private var revisionKey: RevisionKey {
        RevisionKey(
            sessionId: sessionId,
            isGenerating: state?.generating == true,
            listsPage: showsPage && pinnedArtifact?.ref != nil
        )
    }

    /// Every chat file the Canvas renders: created, skill output, uploads and
    /// the project library (absolute paths, `CanvasRenderer`).
    private var canvasFiles: [InspectorArtifact] {
        chatFiles.catalog(for: state).canvasFiles
    }

    /// `resolvePin` stats the disk and `isWhiteboard` reads the manifest; `body` asks for both many
    /// times per evaluation, so each answer is computed once per set of inputs it depends on.
    private var pin: ChatCanvasPin {
        let files = canvasFiles
        let key = CanvasPinMemo.PinKey(
            sessionId: sessionId,
            pinPath: canvasStore.pinPath(for: sessionId),
            files: files,
            revision: memoRevision
        )
        return memo.pin(for: key) { canvasStore.resolvePin(sessionId: sessionId, artifacts: files) }
    }

    private var memoRevision: Int {
        diskRevision &+ canvasStore.reloadToken(for: sessionId) &+ apiService.workspace.filesRevision &+ (state?.generating == true ? 1 : 0)
    }

    /// HTML for anything the table does not name (a pin set before it knew the file).
    private var renderer: CanvasRenderer {
        pinnedArtifact.flatMap { CanvasRenderer.resolve(path: $0.path) } ?? .html
    }

    var offersSource: Bool {
        pinnedArtifact.map { CanvasRenderer.offersSource(path: $0.path) } ?? false
    }

    var pinnedArtifact: InspectorArtifact? {
        if case .ready(let artifact) = pin { return artifact }
        return nil
    }

    private var contentRevision: Int {
        diskRevision + canvasStore.reloadToken(for: sessionId)
    }

    /// A non-whiteboard HTML page: the Design preview's page view and its tools.
    var showsPage: Bool { renderer == .html && !isWhiteboard }

    /// The page the Canvas shows, as an action on it addresses it (`DesignActionTarget`).
    var actionTarget: DesignActionTarget? {
        guard showsPage, let sessionId, let artifact = pinnedArtifact else { return nil }
        // A code workspace's page has no chat ref: it is addressed by its route path (`@fs/<path>`).
        let ref = artifact.ref ?? DesignPreviewRoute.fileRef(path: artifact.path)
        return DesignActionTarget(sessionId: sessionId, ref: ref, version: design.versions.shownRunId)
    }

    /// The formats the runtime names for the page: its unit's list for a chat page (nil until the listing
    /// has named it), the stills of the export route for a workspace page.
    func exportFormats(for artifact: InspectorArtifact) -> [DesignExportFormat]? {
        artifact.ref.map { revisions.exports(sessionId: sessionId, ref: $0) } ?? DesignExportFormat.fsPageFormats
    }

    private var isDrafting: Bool {
        pinnedArtifact.map { ChatCanvasPageView.draft(of: $0, api: apiService) != nil } ?? false
    }

    /// Why Export and Present wait: the model is still writing the page, or an earlier version is shown.
    var actionLock: String? {
        guard pinnedArtifact != nil else { return nil }
        return DesignActionGate.reason(viewingEarlier: design.versions.isViewingEarlier, drafting: isDrafting)
    }

    /// What the design tools (pins, review, versions, the card) act on and need to know: the pinned page, for
    /// a kind that has comments. Improve also needs the listing's design medium.
    private struct DesignKey: Equatable {
        let page: DesignPreviewPage?
        let drafting: Bool
        let offersReview: Bool
        var offersEditing = false
    }

    /// The ref the runtime names the pinned page by: its chat ref, else its route path (`@fs/<path>`). An HTML
    /// page or a PowerPoint file (`office.file`) has one.
    private var pageRef: String? {
        guard let artifact = pinnedArtifact, showsPage || CodeDesignSeed.isPresentation(artifact.path) else { return nil }
        return artifact.ref ?? DesignPreviewRoute.fileRef(path: artifact.path)
    }

    /// The runtime's kind of the pinned page; nil until it named it (the page has no tools then).
    var pageKind: MokunPageKind? {
        guard let pageFacts, pageFacts.ref == pageRef else { return nil }
        return pageFacts.kind
    }

    private struct FactsKey: Hashable {
        let sessionId: String
        let ref: String
        let revision: Int
        let isGenerating: Bool
    }

    private var factsKey: FactsKey? {
        guard let sessionId, let pageRef else { return nil }
        return FactsKey(sessionId: sessionId, ref: pageRef, revision: memoRevision, isGenerating: state?.generating == true)
    }

    private var designKey: DesignKey {
        guard showsPage, !showingSource, !showingChanges, let sessionId, let artifact = pinnedArtifact,
              let kind = pageKind, let facts = pageFacts, MokunPageKind.has(kind, .comment)
        else { return DesignKey(page: nil, drafting: false, offersReview: false) }
        // The write time ends viewing an earlier version when the file changes.
        let page = DesignPreviewPage(
            sessionId: sessionId, ref: facts.ref, absolutePath: artifact.path, title: nil, modifiedAt: Double(diskRevision))
        return DesignKey(
            page: page, drafting: isDrafting,
            offersReview: MokunPageKind.has(kind, .improve) && revisions.medium(sessionId: sessionId, ref: facts.ref) != nil,
            offersEditing: MokunPageKind.has(kind, .edit))
    }

    var showingSource: Bool {
        offersSource && canvasStore.isShowingSource(for: sessionId)
    }

    /// The record beside the page decides the editor chrome; markup in free HTML alone never does.
    private var isWhiteboard: Bool {
        guard renderer == .html else { return false }
        guard let artifact = pinnedArtifact else { return false }
        return memo.isWhiteboard(path: artifact.path, revision: memoRevision) {
            ArtifactBoardEvidence.isWhiteboard(artifact.url)
        }
    }

    var body: some View {
        // Paper card, like the code editor companion.
        VStack(spacing: 0) {
            header
            MokunDivider(strength: .section)
            canvasBody
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(MokunTheme.windowBackground)
                // Over the page, never above it: a banner must not move the page under the pointer.
                .overlay(alignment: .top) { exportStatus.background(MokunTheme.panelBackground) }
        }
        .shellFloatingCard(.paper)
        .padding(.horizontal, ShellCardMetrics.inset)
        .padding(.top, ShellCardMetrics.top)
        .padding(.bottom, ShellCardMetrics.inset + ShellCardMetrics.backDepthInset)
        .frame(maxHeight: .infinity, alignment: .top)
        .designViewer(host: pageHost, isShown: isShown)
        .onExitCommand {
            // The page's Esc arrives as the page agent's message (`onPageEscape`), once.
            guard !viewers.pageOwnsEscape(of: pageHost) else { return }
            canvasStore.escape(sessionId: sessionId, design: design, closesCanvas: true)
        }
        .task(id: revisionKey) {
            guard revisionKey.listsPage else { return }
            await revisions.refresh(sessionId: sessionId, using: apiService)
        }
        .onChange(of: actionTarget, initial: true) { _, target in
            exporter.shown = target
            exporter.pageChanged()
        }
        .onAppear {
            design.client = apiService
            design.host = pageHost
            pageHost.onPageEscape = { [canvasStore, design, apiService] in
                canvasStore.escape(sessionId: apiService.currentState?.sessionId, design: design, closesCanvas: false)
            }
        }
        .task(id: factsKey) {
            guard let key = factsKey else {
                pageFacts = nil
                return
            }
            let facts = await apiService.canvasPageFacts(ref: key.ref, sessionId: key.sessionId)
            guard !Task.isCancelled else { return }
            pageFacts = facts
        }
        .onChange(of: designKey, initial: true) { _, key in
            design.show(key.page, drafting: key.drafting, offersReview: key.offersReview, offersEditing: key.offersEditing)
        }
        // An edit names the write time the runtime read the page at.
        .onChange(of: pageFacts, initial: true) { _, facts in
            if let facts { design.pageWriteTime(facts.modifiedAtMs) }
        }
        // Comment writes anywhere (this client, another, the agent) bump the files revision.
        .onChange(of: apiService.workspace.filesRevision) { _, _ in
            design.comments.refresh()
        }
        // The chat starting or stopping decides whether a step may write the page.
        .onChange(of: state?.generating == true) { _, _ in
            design.history.reload()
        }
        .onDisappear {
            exporter.cancel()
            design.endPicking()
            design.cancelPendingWork()
            pageHost.onPageEscape = nil
        }
        .onChange(of: pinnedArtifact?.path) { _, _ in
            design.endPicking()
            compare.close()
            pickError = nil
            showingChanges = false
            sourceText = nil
            sourcePath = nil
            loadError = nil
            diskRevision = 0
        }
    }

    @ViewBuilder
    private var canvasBody: some View {
        switch pin {
        case .idle:
            MokunEmptyState(
                systemImage: "macwindow",
                title: "No canvas yet",
                text: "Open a file from this chat to see it beside the conversation."
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .missing(let path):
            MokunEmptyState(
                systemImage: "questionmark.folder",
                title: "File is gone",
                text: "\(URL(fileURLWithPath: path).lastPathComponent) is no longer on disk. Open another file from this chat."
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .ready(let artifact):
            if compare.isShown(for: artifact.path) {
                comparePanel()
            } else if showingChanges {
                CanvasChangesView(artifact: artifact, revision: contentRevision)
                    .task(id: artifact.path) {
                        for await _ in ArtifactFileWatcher().events(for: artifact.path) {
                            diskRevision += 1
                        }
                    }
            } else if showingSource {
                ChatCanvasSourceView(text: sourceText, isWhiteboard: isWhiteboard)
                    .task(id: artifact.path) { await loadSource(for: artifact) }
            } else if isWhiteboard, let state {
                WhiteboardCanvasBody(sessionId: state.sessionId, artifact: artifact)
            } else {
                Group {
                    if renderer == .html {
                        preview(for: artifact)
                    } else {
                        CanvasFileBody(artifact: artifact, renderer: renderer, contentRevision: contentRevision)
                    }
                }
                .task(id: artifact.path) {
                    diskRevision = 0
                    // Structured: the watcher ends with this view or a new pin.
                    for await _ in ArtifactFileWatcher().events(for: artifact.path) {
                        diskRevision += 1
                    }
                }
            }
        }
    }

    // MARK: Page (non-whiteboard HTML)

    @ViewBuilder
    private func preview(for artifact: InspectorArtifact) -> some View {
        ChatCanvasPageView(
            artifact: artifact,
            host: pageHost,
            design: design,
            revision: contentRevision,
            pickError: $pickError,
            loadError: $loadError
        )
    }

    /// Export's progress, confirmation or failure (the Design preview's strip).
    private var exportStatus: some View {
        DesignStatusStrip(
            error: exporter.error ?? design.shownError,
            onDismissError: {
                exporter.dismissError()
                design.clearError()
            },
            progress: exporter.progressText,
            canCancel: exporter.format != nil,
            onCancel: { exporter.cancel() },
            notice: exporter.notice ?? design.notice,
            onDismissNotice: {
                exporter.dismissNotice()
                design.dismissNotice()
            },
            onReveal: {
                if let url = exporter.notice?.reveal { DesignExportRun.reveal(url) }
            },
            onUndo: { design.stepHistory(.undo) }
        )
    }

    var pageContext: ArtifactPageContext? {
        ArtifactPageContext(api: apiService, sessionId: sessionId)
    }

    // MARK: Header

    private var header: some View {
        HStack(spacing: 10) {
            MokunIconTile(systemImage: tileSymbol)

            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 6) {
                    titleRow
                    driftBadge
                }
                Text(subtitleText)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
            .layoutPriority(1)

            Spacer(minLength: 8)

            headerToolbar
        }
        .padding(.leading, 12)
        .padding(.trailing, 10)
        .frame(height: ChatCanvasChromeMetrics.headerHeight)
        .onGeometryChange(for: Double.self, of: { Double($0.size.width) }) { headerWidth = $0 }
    }

    func reload() {
        loadError = nil
        canvasStore.reload(sessionId: sessionId)
    }

    /// "Outdated" beside the title of a page written before its design's source changed.
    @ViewBuilder
    private var driftBadge: some View {
        if case .ready(let artifact) = pin, let drift = revisions.drift(sessionId: sessionId, ref: artifact.ref) {
            DesignDriftBadge(drift: drift, update: design.offersReview ? .init(
                lock: design.lock(running: state?.generating == true)
            ) {
                design.request(.restyle, changed: drift, running: state?.generating == true)
            } : nil)
        }
    }

    @ViewBuilder
    private var titleRow: some View {
        if canvasFiles.count > 1, case .ready = pin {
            MokunMenuButton {
                ForEach(canvasFiles) { artifact in
                    Button(artifact.displayName) {
                        canvasStore.open(path: artifact.path, sessionId: sessionId)
                    }
                }
            } label: {
                HStack(spacing: 4) {
                    titleLabel
                    MokunSymbolImage(name: "chevron.down", pointSize: MokunIconSize.chevron, weight: .semibold)
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: 260, alignment: .leading)
            .help("Switch canvas")
        } else {
            titleLabel
        }
    }

    private var titleLabel: some View {
        Text(titleText)
            .font(MokunType.chrome(MokunType.body, weight: .semibold))
            .foregroundStyle(MokunTheme.ink)
            .lineLimit(1)
            .truncationMode(.middle)
    }

    private var titleText: String {
        switch pin {
        case .ready(let artifact): return artifact.displayName
        case .missing(let path): return URL(fileURLWithPath: path).lastPathComponent
        case .idle: return String(localized: "Canvas")
        }
    }

    /// Kind, then the position among this chat's canvases when there are several.
    private var subtitleText: String {
        switch pin {
        case .idle: return String(localized: "Nothing pinned")
        case .missing: return String(localized: "Missing file")
        case .ready(let artifact):
            let kind = isWhiteboard ? String(localized: "Whiteboard") : CanvasRenderer.kindLabel(path: artifact.path)
            guard canvasFiles.count > 1,
                  let index = canvasFiles.firstIndex(where: { $0.path == artifact.path })
            else { return kind }
            return String(localized: "\(kind) · File \(index + 1) of \(canvasFiles.count)")
        }
    }

    private var tileSymbol: String {
        if isWhiteboard { return "scribble.variable" }
        guard let artifact = pinnedArtifact, renderer != .html else { return "macwindow" }
        return artifact.kind.icon
    }

    /// Runs in `.task(id: artifact.path)`: cancelled with the view or a new
    /// pin, and the result only lands while `sourcePath` still names this file.
    private func loadSource(for artifact: InspectorArtifact) async {
        let path = artifact.path
        if sourcePath == path, sourceText != nil { return }
        sourcePath = path
        sourceText = nil
        let url = artifact.url
        let text = await Task.detached(priority: .userInitiated) {
            ArtifactSourceText.load(from: url)
        }.value
        guard !Task.isCancelled, sourcePath == path else { return }
        sourceText = text
    }
}

/// Latest answers of the pane's disk-backed derivations, keyed by what they depend on.
/// A reference type outside observation: filling it during `body` changes no state.
@MainActor
final class CanvasPinMemo {
    struct PinKey: Equatable {
        let sessionId: String?
        let pinPath: String?
        let files: [InspectorArtifact]
        let revision: Int
    }

    private var pinEntry: (key: PinKey, value: ChatCanvasPin)?
    private var whiteboardEntry: (path: String, revision: Int, value: Bool)?

    func pin(for key: PinKey, resolve: () -> ChatCanvasPin) -> ChatCanvasPin {
        if let entry = pinEntry, entry.key == key { return entry.value }
        let value = resolve()
        pinEntry = (key, value)
        return value
    }

    func isWhiteboard(path: String, revision: Int, load: () -> Bool) -> Bool {
        if let entry = whiteboardEntry, entry.path == path, entry.revision == revision { return entry.value }
        let value = load()
        whiteboardEntry = (path, revision, value)
        return value
    }
}
