// DesignTabStore.swift
// State of the Design tab: a
// client view over the chat runtime. It loads the pack catalog and project
// covers, creates a design project (the brief becomes the first message once
// the chat runtime serves the project's folder), and keeps the native preview
// on the newest page. Every rule lives in the runtime; this only calls it.
// Split by concern: the preview (`DesignTabStore+Preview.swift`), share and
// hand-off (`+Share`), catalog previews and covers (`DesignCatalogPreviews.swift`),
// the start page's library (`+Library`).
// Mirrors Tauri `app/use-design-tab.tsx` + `application/design-shell.ts`.

import AppKit
import MokunGUIKit
import Foundation
import Observation

/// A short confirmation under the preview bar; `reveal` offers "Reveal in Finder".
struct DesignNotice: Equatable {
    let text: String
    var reveal: URL?
    /// The change an Undo on this confirmation takes back; nil offers none.
    var undoChangeId: String?
}

/// Whether the runtime's catalog has arrived; the start page shows this
/// instead of an empty catalog while it has not.
enum DesignPackState: Equatable {
    case loading
    case loaded
    case failed(String)
}

@MainActor
@Observable
final class DesignTabStore {
    /// The Design tab is on (runtime surface stays `.chat`).
    private(set) var designTab: Bool
    /// The design project whose preview is open; nil shows the overview. Leaving
    /// and re-entering the tab keeps it, and so does a relaunch (the start
    /// screen's pick, `prepareLaunch`, replaces it).
    private(set) var openProjectId: String?
    var pack: DesignPack = .empty
    private(set) var packState: DesignPackState = .loading
    private(set) var isCreating = false
    private(set) var createError: String?
    /// The import in flight or just ended; the dialog over the shell shows it (`+Import`).
    var importRun: DesignImportRun?
    var isImporting: Bool { importRun?.isRunning == true }
    /// The Design systems tab's last import / removal failure.
    var importError: String?
    /// The Projects tab's last star / unstar failure.
    var projectsError: String?
    /// "Start with context" fetches a GitHub repository.
    var isFetchingSource = false
    var contextError: String?
    /// The picker's preview of the chosen design system.
    var systemPreview: DesignSystemPreview?
    /// The brief of a design this client just created, shown as its first
    /// message until the runtime has sent it, by project id.
    private(set) var pendingBriefs: [String: String] = [:]

    // Preview (`DesignTabStore+Preview.swift`)
    var units: [DesignPreviewUnit] = []
    /// `DesignPreviewPage.id` of the shown page.
    var selectedPageId: String?
    var previewError: String?
    var notice: DesignNotice?
    /// A newer page than the one the user picked: "New version ready — View".
    var newVersionPageId: String?
    /// The source of the page being written, while it has nothing to render yet (the generating stage shows it).
    var draftSource: DesignDraftSource?
    /// The draft whose write just ended while its page is not listed yet: the preview stays on that page
    /// (`DesignDraftPreview.settled`) instead of dropping to nothing for the length of one listing.
    var finishedDraft: DesignDraftStep?
    /// The docked page panel's tab and whether it is open (`DesignTabStore+PagePanel.swift`).
    let pagePanel: DesignPagePanelStore
    /// The design's board over the preview, and the page zoomed into from it (`DesignBoardView`).
    var boardZoom = DesignBoardZoom()

    // Share (`DesignTabStore+Share.swift`)
    var exportingFormat: DesignExportFormat?
    /// The running recording's length (nil for stills).
    var exportingDuration: DesignRecordingDuration?
    /// The Share panel's length choice for recordings.
    var recordingDuration: DesignRecordingDuration = .auto
    var isPreparingHandoff = false
    var isAddingToLibrary = false
    /// The hand-off prompt waiting for the Code tab's composer in its folder.
    var codeComposerPrefill: DesignCodePrefill?
    /// The target picker of "Have it built as an app" while it is open.
    var handoffPicker: DesignHandoffPicker?
    /// The "In a chat project" sheet of a design while it is open (`DesignHandoffModel.swift`).
    var handoff: DesignHandoffModel?

    /// Preview width the user dragged; nil asks for the widest companion.
    private(set) var previewWidth: Double?
    /// The Design tab's own sidebar / inspector choice (`DesignTabShell.swift`).
    private(set) var designColumns: ShellColumnModes
    /// The start page's new design. The template tiles follow its design system.
    var draft = DesignDraft() {
        didSet { catalogPreviews.drawTemplates(in: draft.selectedDesignSystem(in: pack)) }
    }
    var libraryTab: DesignLibraryTab = .projects
    /// How the Projects tab lays out and orders designs (`+Library`).
    var projectLayout: DesignProjectLayout
    var projectSort: DesignProjectSort
    /// When this Mac last opened each design (epoch seconds) before the
    /// runtime kept `lastViewedAt`; read-only, retired per project once
    /// the record carries the runtime's stamp.
    var legacyLastViewed: [String: Double]
    /// Bumped to bring the start page's composer into view and focus its brief.
    private(set) var composerFocusRequest = 0
    /// "Set up your design system" shows in place of the start page (`DesignSystemSetup.swift`).
    var isSetupOpen = false
    let setup = DesignSystemSetupStore()
    /// Which folders of the sidebar tree are open (`+Folders`).
    let folderView: DesignFolderViewState
    /// The "Open in Design" every entry asks for; the one dialog at the window's root shows it
    /// (`CodeDesignHandoff.swift`).
    var openInDesignRequest: OpenInDesignRequest? { didSet { showOwnPage() } }
    @ObservationIgnored private var viewChoices = DesignViewChoices()

    /// The native preview: what it shows, device and zoom, the page agent.
    let preview = DesignPreviewHost(keepsFrame: true)
    /// Comment pins of the previewed page.
    let comments = DesignCommentsStore()
    /// Edit mode and Tweaks of the previewed page.
    let edits = DesignEditStore()
    /// Earlier versions of the previewed page.
    let versions = DesignVersionsStore()
    /// Follows the source of a page the model writes while it renders nothing yet (`draftSource`).
    let draftFeed = DesignDraftSourceFeed()
    /// The one selection: a click picks → the bar over the element (edit, comment, ask in chat).
    let select = DesignSelectStore()
    /// Runtime-rendered template and design-system previews, and project covers.
    let catalogPreviews = DesignCatalogPreviews()
    /// The design's board: the whiteboard file of its pages (`DesignTabStore+Board.swift`).
    let board = DesignBoardStore()
    /// ⌘Z / ⇧⌘Z on the previewed page (`DesignPageHistory.swift`, `+Refine`).
    let history = DesignPageHistoryStore()
    /// "Quick edit" of a selection in one sentence (`DesignQuickEditStore.swift`).
    let quickEdit = DesignQuickEditStore()
    /// Drag, spacing and size handles on the page in Edit mode (`DesignDirectEditor.swift`).
    let direct = DesignDirectEditor()
    /// The slides of a deck page, for the strip beside the preview (`DesignTabStore+DeckStrip.swift`).
    let deckStrip = DesignDeckStrip()
    /// The speaker notes of the shown slide, edited under the canvas (`DesignTabStore+Notes.swift`).
    let notes = DeckNotesStore()
    /// Times how long edits, steps, quick edits and drafts take to show on the page (`DesignMomentClock.swift`).
    let moments = DesignMomentClock(patience: DesignPreviewSchemeHandler.pageLoadTimeout)

    @ObservationIgnored weak var client: (any DesignTabClient)? {
        didSet {
            comments.client = client
            edits.client = client
            select.client = client
            versions.client = client
            catalogPreviews.client = client
            board.client = client
            history.client = client
            quickEdit.client = client
            direct.client = client
            notes.client = client
        }
    }
    @ObservationIgnored let defaults: UserDefaults
    /// Where a save panel asks (tests answer without a modal panel).
    @ObservationIgnored var chooseSaveURL: @MainActor (String) async -> URL? = { await DesignTabStore.runSavePanel($0) }
    /// Follow the newest page until the user picks one.
    @ObservationIgnored var followNewest = true
    /// The project was just opened: its first listing that has pages hands the page the keyboard. A
    /// project that opens empty never does, so a page written later leaves the composer its focus.
    @ObservationIgnored var focusesFirstListing = false
    @ObservationIgnored var previewTask: Task<Void, Never>?
    /// The deck presentation that follows its page when an agent edit rewrites it (`DesignTabStore+Present.swift`).
    @ObservationIgnored weak var presenter: DeckPresenterSession?
    /// How long a finished import stays on screen before its dialog leaves.
    @ObservationIgnored var importFinishedHold: Duration = .milliseconds(1_100)
    @ObservationIgnored var importDismissal: Task<Void, Never>?

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        folderView = DesignFolderViewState(defaults: defaults)
        pagePanel = DesignPagePanelStore()
        designTab = defaults.bool(forKey: MokunDefaultsKey.designTab)
        openProjectId = defaults.string(forKey: MokunDefaultsKey.designOpenProject)
        previewWidth = defaults.object(forKey: MokunDefaultsKey.designPreviewWidth) as? Double
        designColumns = ShellColumnModes(
            sidebar: defaults.string(forKey: MokunDefaultsKey.designSidebarMode) ?? ShellColumnModes.designDefault.sidebar,
            inspector: defaults.string(forKey: MokunDefaultsKey.designInspectorMode) ?? ShellColumnModes.designDefault.inspector
        )
        projectLayout = DesignProjectLayout(rawValue: defaults.string(forKey: MokunDefaultsKey.designProjectLayout) ?? "") ?? .grid
        projectSort = DesignProjectSort(rawValue: defaults.string(forKey: MokunDefaultsKey.designProjectSort) ?? "") ?? .lastViewed
        legacyLastViewed = defaults.object(forKey: MokunDefaultsKey.designLastViewed) as? [String: Double] ?? [:]
        select.comments = comments
        select.edits = edits
        select.preview = preview
        select.viewState = { [weak self] in self?.actionView ?? DesignViewState() }
        comments.preview = preview
        edits.preview = preview
        preview.onPicked = { [weak self] pick in self?.select.adopt(pick) }
        preview.onCollected = { [weak self] pick in self?.select.collect(pick) }
        preview.onCollectionEmptied = { [weak self] in self?.select.collectionEmptied() }
        preview.onPickRefused = { [weak self] reason in self?.select.refusePick(reason) }
        preview.onEscape = { [weak self] in self?.select.pageEscaped() }
        preview.onPageEscape = { [weak self] in _ = self?.closeInnermostLayer() }
        preview.onTextEdited = { [weak self] selector, text, runs in self?.edits.adoptInlineText(selector: selector, text: text, runs: runs) }
        preview.onTyping = { [weak self] selector in self?.edits.beganTyping(selector: selector) }
        preview.onTextDone = { [weak self] in self?.edits.textDone() }
        preview.onPageMode = { [weak self] mode in self?.select.setPageMode(mode) }
        preview.onNavigated = { [weak self] page in self?.followPreviewLink(page) }
        versions.onShownChange = { [weak self] in self?.endActionsOnCurrentFile() }
        pagePanel.showDesign(openProjectId)
        catalogPreviews.liveKeys = { [weak self] in self?.catalogPreviewKeys }
        wireRefine()
    }

    /// The catalog's entries as the previews key them; nil while the catalog is empty (not loaded).
    private var catalogPreviewKeys: Set<String>? {
        guard !pack.isEmpty else { return nil }
        return Set(
            pack.templates.map { DesignCatalogPreviewKind.template.key($0.id) }
                + pack.designSystems.map { DesignCatalogPreviewKind.system.key($0.id) }
        )
    }

    /// The user opened or closed a side column while in the Design tab.
    func setDesignColumns(_ columns: ShellColumnModes) {
        designColumns = columns
        defaults.set(columns.sidebar, forKey: MokunDefaultsKey.designSidebarMode)
        defaults.set(columns.inspector, forKey: MokunDefaultsKey.designInspectorMode)
    }

    // MARK: - Tab

    func clientSurface(for mode: MokunSurfaceMode) -> ClientSurface {
        ClientSurface.of(mode: mode, designTab: designTab)
    }

    /// Chat ↔ Design keep one runtime; the caller switches the runtime mode.
    func select(_ surface: ClientSurface) {
        designTab = surface == .design
        defaults.set(designTab, forKey: MokunDefaultsKey.designTab)
    }

    // MARK: - Projects

    func openProject(in projects: [ChatProject]) -> ChatProject? {
        guard let openProjectId else { return nil }
        return projects.first { $0.id == openProjectId && $0.design != nil }
    }

    /// A design project's preview is on screen (Design tab, project open).
    func isPreviewOpen(mode: MokunSurfaceMode, projects: [ChatProject]) -> Bool {
        clientSurface(for: mode) == .design && openProject(in: projects) != nil
    }

    func isOverviewDue(mode: MokunSurfaceMode, projects: [ChatProject]) -> Bool {
        clientSurface(for: mode) == .design && openProject(in: projects) == nil
    }

    /// Open (or, with nil, close) a design project's preview.
    /// "Last viewed" is the runtime's: opening the project in the chat runtime
    /// (`ModeSwitchCoordinator.launchChatProject`) stamps it.
    func open(_ projectId: String?) {
        guard openProjectId != projectId else { return }
        viewChoices.keep(preview, for: openProjectId)
        openProjectId = projectId
        if let projectId {
            defaults.set(projectId, forKey: MokunDefaultsKey.designOpenProject)
        } else {
            defaults.removeObject(forKey: MokunDefaultsKey.designOpenProject)
        }
        followNewest = true
        focusesFirstListing = projectId != nil
        units = []
        selectedPageId = nil
        newVersionPageId = nil
        previewError = nil
        notice = nil
        pagePanel.showDesign(projectId)
        isBoardOpen = false
        preview.reset()
        viewChoices.restore(preview, for: projectId)
        moments.reset()
        draftFeed.stop()
        finishedDraft = nil
        board.reset()
        select.reset()
        quickEdit.reset()
        direct.reset()
        notes.flush()
        notes.reset()
        exportingFormat = nil
        exportingDuration = nil
        previewTask?.cancel()
        // What the last project's actions reported belongs to that project. A
        // setup still preparing keeps its page until it has created its design.
        contextError = nil
        importError = nil
        projectsError = nil
        createError = nil
        if !setup.isPreparing { isSetupOpen = false }
    }

    // MARK: - Catalog

    /// Fetches the catalog. A failure keeps what was loaded before and is
    /// reported through `packState`, so the start page can offer a retry.
    func loadPack() async {
        guard let client else { return }
        if case .failed = packState { packState = .loading }
        do {
            pack = try await client.designPack()
            packState = .loaded
        } catch {
            // The load was superseded (the screen changed): the next one reports.
            if Task.isCancelled || (error as? URLError)?.code == .cancelled { return }
            packState = .failed(DesignFailure.text(error))
        }
    }

    /// What replaces an empty catalog on the start page: a spinner while it
    /// loads, the reason when it could not. Nil once there is something to show.
    var packNotice: DesignPackState? {
        guard pack.isEmpty, packState != .loaded else { return nil }
        return packState
    }

    // MARK: - Create

    /// The runtime's output type for capturing a design system (`tools/artifact/design-project.ts`).
    static let designSystemOutputType = "design_system"

    /// Back to the composer with the brief focused (after a template or system pick).
    func focusComposer() {
        composerFocusRequest += 1
    }

    /// "Set up design system": a new design of the design-system type, brief focused.
    func startDesignSystemDraft() {
        guard pack.outputType(Self.designSystemOutputType) != nil else { return }
        draft.selectType(Self.designSystemOutputType, in: pack)
        focusComposer()
    }

    /// Creates the start page's draft; the brief and its files clear once it exists.
    func createDraft(projects: ChatProjectStore) async -> ChatProject? {
        guard draft.canCreate(in: pack, isCreating: isCreating), let type = draft.selectedType(in: pack) else { return nil }
        let sent = draft
        let project = await create(
            brief: sent.brief,
            outputType: type,
            template: sent.selectedTemplate(in: pack),
            designSystem: sent.selectedDesignSystem(in: pack),
            // A folder deleted since the "+" click is not sent: the runtime refuses an unknown one.
            folderId: projects.designFolder(with: sent.folderId)?.id,
            files: sent.files,
            projects: projects
        )
        if project != nil { draft.didCreate() }
        return project
    }

    /// Creates the project through the project owner and opens it; the caller
    /// launches the chat runtime in its folder. The brief travels with the
    /// project record and that runtime sends it (CLI `design-brief-delivery.ts`),
    /// so nothing here waits for it — the chat shows it at once.
    /// `designSystem` names a pack or an imported system; the runtime copies
    /// either into the project. `name` defaults to the brief's first line.
    func create(
        brief: String,
        name: String? = nil,
        outputType: String,
        template: String?,
        designSystem: String?,
        folderId: String? = nil,
        files: [URL] = [],
        projects: ChatProjectStore
    ) async -> ChatProject? {
        let text = brief.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !isCreating else { return nil }
        isCreating = true
        createError = nil
        defer { isCreating = false }
        do {
            let project = try await projects.createProject(
                name: name.flatMap { $0.isEmpty ? nil : DesignTabText.nameFromBrief($0) } ?? DesignTabText.nameFromBrief(text),
                summary: text,
                design: ChatProjectDesign(
                    outputType: outputType, template: template, designSystem: designSystem, folderId: folderId
                ),
                brief: text
            )
            // Files go into the project before its runtime starts, which sends them with the brief.
            var refused: [(name: String, reason: String)] = []
            for file in files {
                do {
                    try await client?.addBriefFile(projectId: project.id, path: file.path)
                } catch {
                    refused.append((file.lastPathComponent, DesignFailure.text(error)))
                }
            }
            // The caller opens the project in the shell, which stamps it viewed.
            open(project.id)
            pendingBriefs[project.id] = text
            // After `open`, which starts the preview fresh.
            if !refused.isEmpty {
                previewError = String(localized: "Not attached to the brief: \(DesignTabText.refusedFiles(refused))")
            }
            return project
        } catch {
            createError = DesignFailure.text(error)
            return nil
        }
    }

    /// A project the host created (the one-step design-system setup): open it
    /// and echo its brief until the runtime has sent it.
    func didCreate(_ project: ChatProject, brief: String?) {
        open(project.id)
        if let brief { pendingBriefs[project.id] = brief }
    }

    /// The brief this client sent with `projectId`, while the runtime has not sent it yet.
    func pendingBrief(for projectId: String?) -> String? {
        projectId.flatMap { pendingBriefs[$0] }
    }

    /// The chat has its first user message (the brief arrived): no echo any more.
    func briefDelivered(projectId: String?) {
        guard let projectId, pendingBriefs[projectId] != nil else { return }
        pendingBriefs[projectId] = nil
    }

    // MARK: - Layout

    /// An open design preview takes the browser companion's slot (the Design
    /// tab hides the browser) and asks for its widest width; the shell
    /// resolver clamps it so the chat keeps `companionChatMinWidth` (S3). A
    /// width the user dragged wins. Nil everywhere else.
    nonisolated static func previewCompanionWidth(
        previewOpen: Bool,
        companion: ShellCompanion,
        dragged: Double?
    ) -> CGFloat? {
        guard previewOpen, companion == .browser else { return nil }
        return dragged.map { CGFloat($0) } ?? .greatestFiniteMagnitude
    }

    func setPreviewWidth(_ width: Double) {
        previewWidth = width
        defaults.set(width, forKey: MokunDefaultsKey.designPreviewWidth)
    }

    func cancelPendingWork() {
        notes.cancelPendingWork()
        catalogPreviews.cancelPendingWork()
        previewTask?.cancel()
        dismissFinishedImport()
    }
}
