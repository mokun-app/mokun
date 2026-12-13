import Foundation
import Observation

/// Loads the definition behind a run chat's trigger bubble (its schedule and
/// instruction), so the bubble can say when the agent was due. A deleted agent
/// leaves the bubble with the origin alone.
@MainActor
@Observable
final class AgentTriggerBubbleModel {
    private(set) var agent: AgentSummary?
    private var loadedName: String?

    init(agent: AgentSummary? = nil) {
        self.agent = agent
        loadedName = agent?.name
    }

    func load(agentName: String, api: AgentsAPI) async {
        guard loadedName != agentName else { return }
        // A failed read leaves the name unmarked, so the next appearance asks again.
        guard let agents = try? await api.listAgents(), !Task.isCancelled else { return }
        loadedName = agentName
        agent = agents.first { $0.name.caseInsensitiveCompare(agentName) == .orderedSame }
    }
}

/// The strip above a chat that an agent's editor started ("Test run" or "Dry run"), with the way back.
struct AgentRunBanner: Equatable {
    enum Kind: Equatable {
        /// Writes were only listed.
        case dryRun
        /// A real run started from the editor.
        case testRun
    }

    let kind: Kind
    /// The agent's handle: where "Back to editor" goes.
    let agent: String
    let title: String

    static func make(origin: SessionRunOrigin?, title: String?) -> AgentRunBanner? {
        guard let origin, origin.trigger == "test" else { return nil }
        let shown = title.flatMap { $0.isEmpty ? nil : $0 } ?? "@\(origin.agent)"
        return AgentRunBanner(kind: origin.dryRun == true ? .dryRun : .testRun, agent: origin.agent, title: shown)
    }
}

extension AgentsViewModel {
    func title(ofAgent handle: String) -> String? {
        agents.first { $0.name.caseInsensitiveCompare(handle) == .orderedSame }?.title
    }
}
