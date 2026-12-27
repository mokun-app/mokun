import Foundation

// State around the permission editor that is not the grants themselves: the runtime's sections
// and sentence, a dry run's result and the broader read rules the runtime suggests.

struct AgentPermissionPanel {
    /// The grants grouped for the editor (`describeAgentGrants.sections`).
    var sections = AgentGrantSections()
    /// Words for each rule the runtime knows (`describeAgentGrants.items`), unused verdicts included.
    var items: [String: AgentGrantsDescription.Item] = [:]
    /// The runtime's one sentence for the current grants, in the app's language.
    var summary = ""
    var labels: [String: String] = [:]
    /// What the draft changed against the saved grants, for the marks on its chips.
    var diff: AgentSavedDiff?
    var dismissedSuggestions: Set<String> = []
    /// Rules a dry run proposes that the grants do not hold yet ("Review").
    var proposed: [String] = []
    /// The user is looking at a proposal: the editor moves there once.
    var revealToken = 0
}

/// The runtime's comparison, kept with the saved list it was made against.
struct AgentSavedDiff {
    var saved: [String]
    var changes: AgentGrantChanges
}

/// What a dry run found, from the run's record.
struct AgentDryRunResult: Equatable {
    var sessionId: String
    var status: AgentRunStatus
    /// Epoch milliseconds.
    var startedAt: Double
    var wouldDo: [AgentWouldDo]
    var neededGrants: [String]

    var isFinished: Bool { status != .running && status != .waiting }

    static func make(_ run: AgentRunInfo) -> AgentDryRunResult {
        AgentDryRunResult(
            sessionId: run.sessionId,
            status: run.status,
            startedAt: run.startedAt,
            wouldDo: run.wouldDo ?? [],
            neededGrants: run.neededGrants ?? []
        )
    }

    /// Needed rules the agent's grants do not hold yet.
    func missing(in grants: [String]) -> [String] {
        neededGrants.filter { rule in !grants.contains(rule) }
    }
}
