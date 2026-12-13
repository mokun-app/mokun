import Foundation
import Observation

@MainActor
@Observable
final class AgentEditorModel {
    let api: AgentsAPI
    /// Handles taken by other agents (the saved agent's own is not among them).
    let takenNames: [String]

    var draft: AgentDraft
    /// A read-only agent opened for copying: fields are shown, not editable.
    let isReadOnly: Bool
    /// Schedule and folder triggers exist for chat projects only (tracker D3).
    let triggersEditable: Bool
    /// The projects the home picker offers; nil in a code runtime, where an automation belongs to its workspace.
    var homes: AgentHomeCatalog?

    var isSaving = false
    /// The last Save went through and nothing was edited since (`showsSaved`).
    var savedByUser = false
    /// Triggers of the saved agent that fired and wait to start (pushed status; display only).
    var pending: [AgentPending] = []
    var isTesting = false
    private(set) var failure: AgentEditorFailure?
    /// The latest test run; its tools are offered as grant checkboxes.
    var latestTest: AgentTestRun?
    /// Recorded runs of the saved agent, newest first (test runs included).
    var runs: [AgentRunInfo] = []
    /// Steps and tools of the newest run.
    var latestRunDigest: AgentRunDigest?
    /// Tools the latest test run used.
    var suggestedTools: [String] { latestTest?.digest.tools ?? [] }
    /// The editor opens with the trigger sheet ("More…" on the describe card).
    var opensTriggerSheet = false
    /// The piece a template cannot know: the editor moves there once, when it appears.
    var focus: AgentEditorFocus?
    /// The doctor's last verdict on the saved agent; nil until "Check now" ran.
    var checkResult: AgentCheckResult?
    var isChecking = false
    var servingInfo: ModelServingSlotsInfo?
    /// The thinking levels the chosen (or default) model offers; nil until asked or when it cannot say.
    var thinkingCapabilities: ChatThinkingCapabilities?
    /// The permission editor's sections, sentence and proposals.
    var permissions = AgentPermissionPanel()
    /// The latest dry run's result; its tools were simulated, not run.
    var dryRun: AgentDryRunResult?
    /// The dry run's rules in words (`describeAgentGrants` of what it needs).
    var dryRunNeeds: AgentGrantsDescription?
    /// The dry run's tool steps so far, in the runtime's own titles; refreshed with every poll.
    var dryRunSteps: [AgentRunDigest.Step] = []
    var isDryRunning = false
    /// "Run now" is in flight: a second click does nothing.
    var isStartingRun = false
    /// "Stop watching" was pressed: the dry run's poll ends; the run itself goes on.
    var dryRunWatchStopped = false
    var summaryTask: Task<Void, Never>?
    /// The last grant edit in flight: the next one waits for it.
    var editTask: Task<Void, Never>?

    var onSaved: (() -> Void)?
    /// The saved agent changed while the editor stays open (a test or dry run saved it): the agents list reloads.
    var onListChanged: (() -> Void)?
    var onOpenSession: ((String) -> Void)?
    /// The runs that wait for an answer now (the pushed Agents status).
    var waitingRuns: () -> [AgentsStatus.Waiting] = { [] }
    /// Answers a waiting run the way the Agents page does.
    var onAnswerWaiting: ((AgentsStatus.Waiting, AgentWaitingAnswer.Choice) -> Void)?
    /// The runtime recorded the user's trust: the list reloads.
    var onTrusted: (() -> Void)?
    var isTrusting = false
    /// Bumped when link consent changes, so the view re-reads it (the consent lives in UserDefaults).
    var linkPermissionRevision = 0
    /// The definition as last saved (or opened): what "unsaved changes" is measured against.
    var baseline: NSDictionary

    var tasks: [Task<Void, Never>] = []

    /// The runtime that owns every agent run, for a start this runtime answers `wrong_runtime` to.
    var chatRuntime: (() -> AgentLinkAPI?)?
    /// The latest occurrence of the saved agent that did not run (pushed status; display only).
    var didNotRun: AgentDidNotRun?
    /// The last save found the file changed since the editor loaded it: Reload or Save anyway.
    var saveConflict = false
    /// The runtime refused to create the agent because the handle is taken.
    var handleTaken = false
    /// A free handle the runtime offered while the typed one is taken.
    var nameOffer: String?
    /// Waits for the title to settle before asking for a handle.
    var nameDebounce: Duration = .milliseconds(350)
    var nameTask: Task<Void, Never>?

    init(
        api: AgentsAPI,
        draft: AgentDraft,
        takenNames: [String],
        isReadOnly: Bool = false,
        triggersEditable: Bool = true
    ) {
        self.api = api
        self.draft = draft
        self.baseline = NSDictionary(dictionary: (draft.isNew ? AgentDraft() : draft).definition())
        self.takenNames = takenNames
        self.isReadOnly = isReadOnly
        self.triggersEditable = triggersEditable
    }

    func cancelPendingWork() {
        tasks.forEach { $0.cancel() }
        tasks = []
        summaryTask?.cancel()
        summaryTask = nil
        editTask?.cancel()
        editTask = nil
        nameTask?.cancel()
        nameTask = nil
    }

    func fail(_ kind: AgentEditorFailure.Kind, _ message: String) {
        failure = AgentEditorFailure(kind: kind, message: message)
    }

    func fail(_ kind: AgentEditorFailure.Kind, _ error: Error) {
        fail(kind, error.localizedDescription)
    }

    /// The action of this kind went through: only its own failure goes away.
    func clearFailure(_ kind: AgentEditorFailure.Kind) {
        if failure?.kind == kind { failure = nil }
    }

    func dismissFailure() {
        failure = nil
    }

    func launch(_ work: @escaping @MainActor () async -> Void) {
        tasks.removeAll { $0.isCancelled }
        tasks.append(Task { await work() })
    }
}
