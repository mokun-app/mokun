import Foundation
import Observation

/// Owns the Agents page: the list, the "Waiting for you" answers, the Results
/// inbox, pausing, deleting, and opening the editor. The runtime plans and runs; this only displays and
/// forwards (tracker D7).
@MainActor
@Observable
final class AgentsViewModel {
    typealias WaitingChoice = AgentWaitingAnswer.Choice

    enum DraftPhase {
        case idle
        case drafting
        case confirm(AgentDraftConfirm)
    }

    private let api: AgentsAPI

    private(set) var agents: [AgentSummary] = []
    private(set) var isLoading = false
    private(set) var loadError: String?
    private(set) var waiting: [AgentsStatus.Waiting] = []
    /// Waiting runs whose answer is on its way.
    private(set) var answering: Set<String> = []
    /// The Results inbox under the current filter, newest first.
    private(set) var inbox: [AgentInboxRun] = []
    private(set) var isLoadingInbox = false
    /// Why the last Results read failed; the rows on screen stay.
    private(set) var inboxError: String?
    /// How many Results rows show; "Show more" adds a page.
    private(set) var visibleInboxCount = AgentsViewModel.inboxPage
    var inboxFilter: AgentInboxFilter = .all
    /// Finished runs nobody opened (pushed `agentsStatus`).
    private(set) var unreadCount = 0
    /// Global pause (pushed `agentsStatus`).
    private(set) var allPaused = false
    /// An agent has a schedule or folder trigger: it fires only while Mokun is running.
    var hasTriggersNeedingMokun: Bool {
        agents.contains { $0.triggers.contains(where: \.needsMokunRunning) }
    }
    /// The status entry of every agent, by `projectId|name` (pushed `agentsStatus`): pending triggers, the
    /// occurrence that did not run, the effective notify mode.
    private(set) var statusEntries: [String: AgentsStatus.Entry] = [:]
    /// Agents whose pause switch or the global one is on its way.
    private(set) var pausing: Set<String> = []
    /// The runtime's template catalog in the app's language, and the connectors it hints at.
    private(set) var bundledTemplates: [BundledAgentTemplate] = []
    private(set) var connectors = AgentConnectorState.unknown
    /// The category tab of the Templates section; nil = all.
    var templateCategory: AgentTemplateCategory?

    static let inboxPage = 20

    var visibleInbox: [AgentInboxRun] { Array(inbox.prefix(visibleInboxCount)) }
    var hasMoreInbox: Bool { inbox.count > visibleInboxCount }

    /// Non-nil while the editor replaces the list.
    private(set) var editor: AgentEditorModel?
    /// A chat's request that would replace an editor holding unsaved changes; the page asks first.
    var pendingIntent: AgentsPageIntent?
    var deleteCandidate: AgentSummary?
    /// The describe field; it only pre-fills the new agent's instruction.
    var describeText = ""
    /// False in the Code tab: workspace agents get `@` only (tracker D3).
    var triggersEditable = true
    /// The chat projects the home picker and the list's tags know; the Code tab has no homes to choose.
    var homes = AgentHomeCatalog()
    /// The list's filter by home project; `.all` unless the list has more than one home.
    var homeFilter = AgentHomeFilter.all
    /// "Continue" on the describe card: the runtime drafts, the user confirms.
    private(set) var draftPhase = DraftPhase.idle

    /// Open a run chat (a test run, "Run now").
    var onOpenSession: ((String) -> Void)?
    /// A message for the toast: text, isError.
    var onNotice: ((String, Bool) -> Void)?
    /// The runtime that owns every agent run, for a start this runtime answers `wrong_runtime` to.
    var chatRuntime: (() -> AgentLinkAPI?)?

    private var loadTask: Task<Void, Never>?
    private var templatesTask: Task<Void, Never>?
    private var inboxTask: Task<Void, Never>?
    private var draftTask: Task<Void, Never>?
    private var actionTasks: [Task<Void, Never>] = []
    /// Agents whose run request is in flight: a second click while it is does nothing.
    private(set) var starting: Set<String> = []
    private var statusSignature = ""
    /// Bumped by every local pause change and by its answer: a list read that began before one is older than it.
    private var pauseSequence = 0
    /// An editor requested before the list had loaded.
    private var pendingEdit: String?
    /// The runtime the editor belongs to (`follow(scope:)`).
    private var scope: String?

    init(api: AgentsAPI) {
        self.api = api
    }

    /// The page went away but the view model stays (`MokunAppState.agentsViewModel`): only the reads
    /// that the next appearance repeats stop. The open editor, its dry run and the actions in flight go on.
    func suspendPageReads() {
        loadTask?.cancel()
        loadTask = nil
        templatesTask?.cancel()
        templatesTask = nil
        inboxTask?.cancel()
        inboxTask = nil
        isLoading = false
        isLoadingInbox = false
    }

    func cancelPendingWork() {
        loadTask?.cancel()
        loadTask = nil
        templatesTask?.cancel()
        templatesTask = nil
        inboxTask?.cancel()
        inboxTask = nil
        draftTask?.cancel()
        draftTask = nil
        actionTasks.forEach { $0.cancel() }
        actionTasks = []
        editor?.cancelPendingWork()
    }

    // MARK: List

    func load() {
        loadTask?.cancel()
        isLoading = agents.isEmpty
        let sequence = pauseSequence
        loadTask = Task { [weak self] in
            guard let self else { return }
            do {
                let list = self.triggersEditable ? try await self.api.listAgentsOfEveryProject() : try await self.api.listAgents()
                guard !Task.isCancelled else { return }
                // A pause flipped while this was in flight: its answer would flip the switch back; the status push reloads.
                guard sequence == self.pauseSequence else { self.isLoading = false; return }
                self.agents = list
                self.loadError = nil
                self.openPendingEdit(listIsFresh: true)
            } catch {
                guard !Task.isCancelled else { return }
                self.loadError = error.localizedDescription
                self.pendingEdit = nil
            }
            self.isLoading = false
        }
    }

    /// Follows the pushed `agentsStatus`; the list and the inbox reload when a run
    /// starts to wait, stops waiting, finishes unread, a pause flips, or the next
    /// scheduled run moves.
    func applyStatus(_ status: AgentsStatus?) {
        waiting = status?.waiting ?? []
        unreadCount = status?.unreadCount ?? 0
        allPaused = status?.paused ?? false
        statusEntries = Dictionary(
            (status?.agents ?? []).map { (Self.pendingKey(name: $0.name, projectId: $0.projectId), $0) },
            uniquingKeysWith: { first, _ in first }
        )
        syncEditor()
        let waitingIds = status?.waiting.map { "\($0.sessionId):\($0.askId ?? "")" }.joined(separator: ",") ?? ""
        let nextRuns = status?.nextRuns.map { "\($0.agent)@\($0.nextRunAt)" }.joined(separator: ",") ?? ""
        let pausedAgents = status?.agents.filter(\.paused).map(\.name).joined(separator: ",") ?? ""
        let signature = [waitingIds, nextRuns, String(unreadCount), String(allPaused), pausedAgents].joined(separator: "|")
        guard signature != statusSignature else { return }
        // The first status only seeds the signature; the page's own appear loads the list.
        let seeded = statusSignature.isEmpty
        statusSignature = signature
        if !seeded {
            load()
            loadInbox()
        }
    }

    private static func pendingKey(name: String, projectId: String) -> String { "\(projectId)|\(name)" }

    /// The runtime's status entry of the agent; a project-less lookup (the editor) takes the handle's only match.
    func statusEntry(name: String?, projectId: String?) -> AgentsStatus.Entry? {
        guard let name else { return nil }
        if let projectId, let own = statusEntries[Self.pendingKey(name: name, projectId: projectId)] { return own }
        let named = statusEntries.filter { $0.key.hasSuffix("|\(name)") }
        return named.count == 1 ? named.values.first : nil
    }

    /// What waits to start for the agent.
    func pending(name: String?, projectId: String?) -> [AgentPending] {
        statusEntry(name: name, projectId: projectId)?.pending ?? []
    }

    /// The status entry is the fresher fact; a listing row answers while the status has none for the agent.
    func pending(for agent: AgentSummary) -> [AgentPending] {
        statusEntry(name: agent.name, projectId: agent.projectId)?.pending ?? agent.pending
    }

    func didNotRun(for agent: AgentSummary) -> AgentDidNotRun? {
        guard let entry = statusEntry(name: agent.name, projectId: agent.projectId) else { return agent.didNotRun }
        return entry.didNotRun
    }

    func pendingLines(for agent: AgentSummary) -> [AgentPendingLine] {
        AgentPendingLine.lines(pending(for: agent))
    }

    /// "Did not run at 08:00 — …" under an agent row; none while occurrences are pending.
    func didNotRunLine(for agent: AgentSummary) -> AgentDidNotRunLine? {
        AgentDidNotRunLine.shown(didNotRun(for: agent), pending: pending(for: agent))
    }

    /// The open editor shows the saved agent's live facts.
    private func syncEditor() {
        guard let editor, let name = editor.draft.savedName else { return }
        let entry = statusEntry(name: name, projectId: nil)
        editor.pending = entry?.pending ?? []
        editor.didNotRun = entry?.didNotRun
        if let mode = entry?.notifyMode.flatMap(AgentNotifyMode.init(rawValue:)) { editor.draft.runtimeNotifyMode = mode }
    }

    // MARK: Templates

    var templateCards: [AgentTemplateCard] {
        AgentTemplateCatalog.cards(bundledTemplates, connectors: connectors, showsTriggers: triggersEditable)
    }

    var visibleTemplates: [AgentTemplateCard] {
        AgentTemplateCatalog.filter(templateCards, by: templateCategory)
    }

    var templateCategories: [AgentTemplateCategory] {
        AgentTemplateCatalog.categories(in: templateCards)
    }

    /// Reads the catalog and the connectors' state; a failed read keeps what is shown.
    func loadTemplates() {
        templatesTask?.cancel()
        templatesTask = Task { [weak self] in
            guard let self else { return }
            let list = try? await self.api.listAgentTemplates()
            let connectors = await self.api.connectorState()
            guard !Task.isCancelled else { return }
            if let list { self.bundledTemplates = list }
            self.connectors = connectors
            if let category = self.templateCategory, !self.templateCategories.contains(category) { self.templateCategory = nil }
        }
    }

    // MARK: Results

    func loadInbox() {
        inboxTask?.cancel()
        isLoadingInbox = inbox.isEmpty
        let filter = inboxFilter
        inboxTask = Task { [weak self] in
            guard let self else { return }
            do {
                let runs = try await self.api.listAgentInbox(filter: filter, limit: nil)
                guard !Task.isCancelled, self.inboxFilter == filter else { return }
                self.inbox = runs
                self.inboxError = nil
            } catch {
                guard !Task.isCancelled, self.inboxFilter == filter else { return }
                // A failed read keeps the rows on screen; the list is a view of the ledger, not the ledger.
                self.inboxError = error.localizedDescription
            }
            self.isLoadingInbox = false
        }
    }

    func selectInbox(filter: AgentInboxFilter) {
        guard filter != inboxFilter else { return }
        inboxFilter = filter
        inbox = []
        inboxError = nil
        visibleInboxCount = Self.inboxPage
        loadInbox()
    }

    func showMoreInbox() {
        visibleInboxCount += Self.inboxPage
    }

    /// Opening the run chat reads it (the runtime marks it); the inbox follows the status push. A skipped or
    /// blocked record has no chat: its agent's editor opens with the check running.
    func open(_ run: AgentInboxRun) {
        if run.opensChat {
            onOpenSession?(run.sessionId)
            return
        }
        let agent = agents.first {
            $0.name.caseInsensitiveCompare(run.agent) == .orderedSame && ($0.projectId.map { $0 == run.projectId } ?? true)
        }
        if let agent {
            edit(agent, checking: true)
        } else {
            onNotice?(String(localized: "Could not find @\(run.agent). It may have been deleted."), true)
        }
    }

    // MARK: Pause

    func setPaused(_ agent: AgentSummary, _ paused: Bool) {
        guard let scope = agent.writeScope, !pausing.contains(agent.id) else { return }
        pausing.insert(agent.id)
        pauseSequence += 1
        setLocalPause(agent.id, paused)
        launch { [weak self] in
            guard let self else { return }
            defer { self.pausing.remove(agent.id); self.pauseSequence += 1 }
            do {
                try await self.api.setAgentPaused(name: agent.name, scope: scope, projectId: agent.projectId, paused: paused)
            } catch {
                self.setLocalPause(agent.id, !paused)
                self.onNotice?(String(localized: "Could not change \(agent.title) — \(error.localizedDescription)"), true)
            }
        }
    }

    func setAllPaused(_ paused: Bool) {
        guard !pausing.contains(Self.allKey) else { return }
        pausing.insert(Self.allKey)
        pauseSequence += 1
        allPaused = paused
        launch { [weak self] in
            guard let self else { return }
            defer { self.pausing.remove(Self.allKey); self.pauseSequence += 1 }
            do {
                try await self.api.setAgentsPaused(paused)
            } catch {
                self.allPaused = !paused
                self.onNotice?(String(localized: "Could not change the pause — \(error.localizedDescription)"), true)
            }
        }
    }

    private static let allKey = "*"

    /// The switch answers at once; the pushed status confirms it.
    private func setLocalPause(_ id: String, _ paused: Bool) {
        guard let index = agents.firstIndex(where: { $0.id == id }) else { return }
        agents[index].paused = paused
    }

    // MARK: Editor

    private func makeEditor(_ draft: AgentDraft, ignoring name: String?, readOnly: Bool = false) -> AgentEditorModel {
        // A handle is free per home: the ones of its own home and the callable ones (which every chat sees) are taken.
        let sameHome = agents.filter { !triggersEditable || $0.callable || $0.homeProjectId == draft.home.projectId }
        let taken = sameHome.map(\.name).filter { $0.caseInsensitiveCompare(name ?? "\u{0}") != .orderedSame }
        let model = AgentEditorModel(
            api: api,
            draft: draft,
            takenNames: taken,
            isReadOnly: readOnly,
            triggersEditable: triggersEditable
        )
        model.homes = triggersEditable ? homes : nil
        model.pending = pending(name: draft.savedName, projectId: nil)
        model.chatRuntime = { [weak self] in self?.chatRuntime?() }
        if draft.isNew, draft.name.isEmpty, !draft.title.isEmpty { model.suggestName(for: draft.title, debounce: .zero) }
        model.onSaved = { [weak self] in self?.editorSaved() }
        model.onListChanged = { [weak self] in self?.load() }
        model.onTrusted = { [weak self] in self?.load() }
        model.onOpenSession = { [weak self] id in self?.onOpenSession?(id) }
        model.waitingRuns = { [weak self] in self?.waiting ?? [] }
        model.onAnswerWaiting = { [weak self] item, choice in self?.answer(item, choice) }
        return model
    }

    /// `checking` runs the doctor as the editor opens ("Check now" in a row's menu).
    func edit(_ agent: AgentSummary, checking: Bool = false) {
        let model = makeEditor(AgentDraft(editing: agent), ignoring: agent.name, readOnly: agent.readOnly)
        model.pending = pending(for: agent)
        model.didNotRun = didNotRun(for: agent)
        model.loadTestRunTools()
        model.refreshServing()
        model.refreshThinking()
        model.refreshGrantsSummary()
        if checking { model.checkNow() }
        showEditor(model)
    }

    /// A new agent; `instruction`, `trigger` and `title` only pre-fill the form.
    func beginNew(
        instruction: String = "", title: String = "", trigger: AgentTrigger? = nil, grants: [String] = [], homeProjectId: String? = nil
    ) {
        var draft = AgentDraft()
        draft.home = newAgentHome(preferring: homeProjectId)
        draft.prompt = instruction.trimmingCharacters(in: .whitespacesAndNewlines)
        draft.grants = grants
        if let trigger, triggersEditable { draft.triggers = [trigger] }
        let model = makeEditor(draft, ignoring: nil)
        if !title.isEmpty { model.setTitle(title, debounce: .zero) }
        model.refreshGrantsSummary()
        model.loadTriggerSummaries()
        showEditor(model)
    }

    /// "Use template": the editor opens pre-filled and moves to the piece the template cannot know.
    func begin(templateId: String, folder: String? = nil) {
        guard let template = bundledTemplates.first(where: { $0.id == templateId }) else { return }
        let seed = AgentTemplateCatalog.seed(template, editsTriggers: triggersEditable, folder: folder)
        var draft = AgentDraft()
        draft.home = newAgentHome(preferring: nil)
        draft.prompt = seed.instruction
        draft.triggers = seed.triggers
        draft.grants = seed.grants
        draft.tools = seed.tools.isEmpty ? nil : seed.tools
        draft.notifyMode = seed.notifyMode
        draft.session = seed.session
        draft.deliver = seed.deliver
        let model = makeEditor(draft, ignoring: nil)
        model.setTitle(seed.title, debounce: .zero)
        model.setName(AgentNaming.unique(seed.handle, taken: agents.map(\.name)))
        model.focus = seed.focus
        model.refreshGrantsSummary()
        model.loadTriggerSummaries()
        showEditor(model)
    }

    /// "Continue": the runtime drafts the agent from the description. When it cannot, the plain pre-fill opens
    /// without a word about it.
    func continueFromDescribeField() {
        let text = describeText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, case .idle = draftPhase else { return }
        draftPhase = .drafting
        draftTask = Task { [weak self] in
            guard let self else { return }
            guard let result = try? await self.api.draftAgent(text: text), !Task.isCancelled else {
                if !Task.isCancelled { self.draftPhase = .idle; self.beginFromDescribeField() }
                return
            }
            let confirm = await self.makeConfirm(result)
            guard !Task.isCancelled else { return }
            self.draftPhase = .confirm(confirm)
        }
    }

    private func makeConfirm(_ result: AgentDraftResult) async -> AgentDraftConfirm {
        var summaries: [String] = []
        if triggersEditable {
            for trigger in result.triggers {
                summaries.append((try? await api.previewTrigger(trigger, count: 1))?.summary ?? "")
            }
        }
        let grants = result.grants.isEmpty ? nil : (try? await api.describeGrants(result.grants))?.summary
        return AgentDraftConfirm.make(
            result,
            triggerSummaries: summaries,
            grantsSummary: grants,
            takenNames: agents.map(\.name),
            triggersEditable: triggersEditable
        )
    }

    func cancelDraft() {
        draftTask?.cancel()
        draftPhase = .idle
    }

    /// "Edit": the editor opens pre-filled with everything the draft proposed.
    func editDraft() {
        guard case .confirm(let confirm) = draftPhase else { return }
        draftPhase = .idle
        describeText = ""
        let model = makeEditor(confirm.draft, ignoring: nil)
        model.focus = confirm.missingField
        model.loadTriggerSummaries()
        model.refreshGrantsSummary()
        showEditor(model)
    }

    /// "Create": saves the draft as it is; a draft the editor would refuse opens the editor instead.
    /// `simulate` ("Create and dry run") saves it, then starts a dry run.
    func createDraft(simulate: Bool = false) {
        guard case .confirm(let confirm) = draftPhase else { return }
        draftPhase = .idle
        describeText = ""
        let model = makeEditor(confirm.draft, ignoring: nil)
        if model.problem == nil, confirm.canCreate {
            showEditor(model)
            model.save(thenDryRun: simulate)
        } else {
            model.focus = confirm.missingField
            model.refreshGrantsSummary()
            showEditor(model)
        }
    }

    func beginFromDescribeField(trigger: AgentTrigger? = nil, opensTriggerSheet: Bool = false) {
        beginNew(instruction: describeText, trigger: trigger)
        editor?.opensTriggerSheet = opensTriggerSheet && triggersEditable
        describeText = ""
    }

    /// What the chat asked for: an agent's editor, or a new agent made from a chat. The editor already open for
    /// that agent stays as it is (back from its dry-run chat); one with unsaved changes is not replaced before
    /// the person decides (`pendingIntent`).
    func apply(intent: AgentsPageIntent) {
        if case .edit(let name) = intent, editor?.draft.savedName?.caseInsensitiveCompare(name) == .orderedSame {
            return
        }
        if editor?.hasUnsavedChanges == true {
            pendingIntent = intent
            return
        }
        open(intent)
    }

    func confirmPendingIntent() {
        guard let intent = pendingIntent else { return }
        pendingIntent = nil
        closeEditor()
        open(intent)
    }

    func dismissPendingIntent() {
        pendingIntent = nil
    }

    private func open(_ intent: AgentsPageIntent) {
        switch intent {
        case .edit(let name):
            pendingEdit = name
            openPendingEdit()
            if pendingEdit != nil { load() }
        case .new(let seed):
            beginNew(instruction: seed.instruction, title: seed.title, grants: seed.tools, homeProjectId: seed.homeProjectId)
        }
    }

    /// A list that does not hold the requested agent ends the request: a later list must not open it over another editor.
    private func openPendingEdit(listIsFresh: Bool = false) {
        guard let name = pendingEdit else { return }
        guard let agent = agents.first(where: { $0.name.caseInsensitiveCompare(name) == .orderedSame }) else {
            guard listIsFresh else { return }
            pendingEdit = nil
            onNotice?(String(localized: "Could not find @\(name). It may have been deleted."), true)
            return
        }
        pendingEdit = nil
        edit(agent)
    }

    /// The agents list follows: the editor may have saved or tested.
    func closeEditor() {
        guard editor != nil else { return }
        showEditor(nil)
        load()
    }

    /// The editor belongs to the runtime it was opened on; its saves, trust and checks go to whichever is active now.
    /// A different surface, chat project or code workspace closes it (a switch with unsaved edits was confirmed first).
    func follow(scope next: String, triggersEditable: Bool) {
        self.triggersEditable = triggersEditable
        defer { scope = next }
        guard let scope, scope != next else { return }
        pendingEdit = nil
        pendingIntent = nil
        closeEditor()
        load()
        loadInbox()
    }

    /// The one place the open editor changes: the replaced editor's dry-run poll and saves stop with it.
    private func showEditor(_ model: AgentEditorModel?) {
        guard editor !== model else { return }
        editor?.cancelPendingWork()
        editor = model
    }

    private func editorSaved() {
        closeEditor()
        onNotice?(String(localized: "Automation saved"), false)
    }

    // MARK: Actions

    func runNow(_ agent: AgentSummary) {
        guard starting.insert(agent.name).inserted else { return }
        launch { [weak self] in
            guard let self else { return }
            defer { self.starting.remove(agent.name) }
            do {
                let sessionId = try await AgentStartRouting.start(AgentRunRequest(name: agent.name, projectId: agent.projectId), on: self.api, chatRuntime: self.chatRuntime)
                self.onOpenSession?(sessionId)
            } catch let refusal as AgentRunRefusal where refusal.needsTrust {
                self.edit(agent)
                self.onNotice?(String(localized: "\(agent.title) needs your trust before it can run."), true)
            } catch {
                self.onNotice?(String(localized: "Could not start \(agent.title) — \(error.localizedDescription)"), true)
            }
        }
    }

    func confirmDelete(_ agent: AgentSummary) {
        guard !agent.readOnly else { return }
        deleteCandidate = agent
    }

    func performDelete(_ agent: AgentSummary) {
        deleteCandidate = nil
        guard let scope = agent.writeScope else { return }
        launch { [weak self] in
            guard let self else { return }
            do {
                try await self.api.deleteAgent(scope: scope, name: agent.name, projectId: agent.projectId)
                AgentLinkConsent().revoke(agent: agent.name)
                self.agents.removeAll { $0.id == agent.id }
                if self.editor?.draft.savedName == agent.name { self.closeEditor() } else { self.load() }
            } catch {
                self.onNotice?(String(localized: "Could not delete \(agent.title) — \(error.localizedDescription)"), true)
            }
        }
    }

    // MARK: Waiting for you

    func canAlwaysAllow(_ item: AgentsStatus.Waiting) -> Bool {
        AgentWaitingAnswer.canAlwaysAllow(item)
    }

    func answer(_ item: AgentsStatus.Waiting, _ choice: WaitingChoice) {
        guard !answering.contains(item.sessionId), !AgentWaitingAnswer.isAnswering(item) else { return }
        answering.insert(item.sessionId)
        launch { [weak self] in
            guard let self else { return }
            defer { self.answering.remove(item.sessionId) }
            do {
                let scope = choice == .always ? await AgentWaitingAnswer.resolveScope(for: item, known: self.agents, api: self.api) : nil
                try await AgentWaitingAnswer.perform(choice, item: item, scope: scope, api: self.api)
            } catch {
                self.onNotice?(String(localized: "Could not answer \(item.title) — \(error.localizedDescription)"), true)
            }
        }
    }

    private func launch(_ work: @escaping @MainActor () async -> Void) {
        actionTasks.removeAll { $0.isCancelled }
        actionTasks.append(Task { await work() })
    }
}
