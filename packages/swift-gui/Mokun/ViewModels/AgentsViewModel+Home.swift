import Foundation

// The automations' home projects on the page: the filter, a row's tag and where a new automation starts.

extension AgentsViewModel {
    /// The homes the filter offers; empty (no filter) with fewer than two.
    var homeFilterOptions: [AgentHomeFilter] {
        triggersEditable ? AgentHomeFilter.options(for: agents, catalog: homes) : []
    }

    /// The agents under the filter; a filter whose home has no automation left shows them all.
    var shownAgents: [AgentSummary] {
        homeFilterOptions.contains(homeFilter) ? agents.filter(homeFilter.matches) : agents
    }

    /// The project tag of a row: the catalog's project, else the name the runtime gave; none without a home.
    func homeTag(of agent: AgentSummary) -> AgentHomeProject? {
        guard let id = agent.homeProjectId else { return nil }
        return homes.project(id) ?? AgentHomeProject(id: id, name: agent.homeProjectName ?? id, iconId: nil, colorId: nil)
    }

    /// Where a new automation starts: the project the person came from, else the one the list is filtered to,
    /// else no project. The Code tab has no homes.
    func newAgentHome(preferring projectId: String?) -> AgentHomeChoice {
        guard triggersEditable else { return AgentHomeChoice() }
        if case .project(let filtered) = homeFilter, projectId == nil { return homes.choice(project: filtered) }
        return homes.choice(project: projectId)
    }
}
