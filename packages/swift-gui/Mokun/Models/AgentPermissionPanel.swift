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
    /// The sections of the grants as last saved, for marking what the draft changed.
    var saved: AgentSavedSections?
    var dismissedSuggestions: Set<String> = []
    /// Rules a dry run proposes that the grants do not hold yet ("Review").
    var proposed: [String] = []
    /// The user is looking at a proposal: the editor moves there once.
    var revealToken = 0
}

/// The runtime's sections for one list of grants, kept with the list they describe.
struct AgentSavedSections {
    var grants: [String]
    var sections: AgentGrantSections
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

enum AgentGrantSuggestionText {
    /// "Allow reading any website?" / "Allow reading <folder>?" from the runtime's words for the rule.
    static func title(_ suggestion: AgentGrantSuggestion, item: AgentGrantsDescription.Item?) -> String {
        if suggestion.basis == "domains" {
            if item?.family == "browser" { return String(localized: "Allow using the browser on any website?") }
            return String(localized: "Allow reading any website?")
        }
        if let subject = item?.subject, !subject.isEmpty {
            let folder = AgentTriggerFormat.folderName(subject)
            return String(localized: "Allow reading \(folder)?")
        }
        return String(localized: "Allow \(item?.label ?? suggestion.rule)?")
    }
}
