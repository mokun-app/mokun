import Foundation

/// The project an automation request addresses. The runtime reads three states: a string names that project,
/// `null` the chats without a project, an absent key the project on screen. A bare optional cannot say both
/// "absent" and "null", so a call that needs the second says it with this.
enum AgentHomeParam: Equatable, Sendable {
    /// The key is left out: the runtime's own project (the Code tab's workspace, the chat on screen).
    case onScreen
    /// `projectId: null`: the chats without a project.
    case none
    case project(String)

    /// The `projectId` entry this addresses, nil when the key stays out.
    var wireValue: Any? {
        switch self {
        case .onScreen: return nil
        case .none: return NSNull()
        case .project(let id): return id
        }
    }

    func apply(to params: inout [String: Any]) {
        if let value = wireValue { params["projectId"] = value }
    }
}

/// A place an automation file lives: its folder (`scope`) and the home project that folder belongs to.
struct AgentHomeLocation: Equatable, Sendable {
    var scope: AgentScope
    var home: AgentHomeParam

    /// The `from` / `to` object of `moveAgent`.
    var wire: [String: Any] {
        var object: [String: Any] = ["scope": scope.rawValue]
        home.apply(to: &object)
        return object
    }
}

/// Where an automation is at home and who can call it, as the editor lets the person choose: one project, or no
/// project — then either only the chats without a project, or every chat (callable). "Callable from every
/// project" exists only without a home project; a home project is never callable.
struct AgentHomeChoice: Equatable, Sendable {
    /// The home project; nil is "No project".
    private(set) var projectId: String?
    /// Without a project: the `@` handle works in every project's chats (scope `user`).
    private(set) var callable: Bool

    init(projectId: String? = nil, callable: Bool = false) {
        self.projectId = projectId
        self.callable = projectId == nil && callable
    }

    /// The home of a listed automation. An older runtime names none: a `user`-scope file is the callable one.
    init(_ agent: AgentSummary) {
        self.init(projectId: agent.homeProjectId, callable: agent.callable)
    }

    var scope: AgentScope { projectId == nil && callable ? .user : .project }

    var location: AgentHomeLocation {
        if let projectId { return AgentHomeLocation(scope: .project, home: .project(projectId)) }
        return AgentHomeLocation(scope: scope, home: callable ? .onScreen : .none)
    }

    /// Picking a project leaves "Use in every project" behind; "No project" starts with it off.
    mutating func choose(project id: String?) {
        projectId = id
        callable = false
    }

    mutating func setCallable(_ value: Bool) {
        callable = projectId == nil && value
    }
}

/// A chat project the home picker offers.
struct AgentHomeProject: Equatable, Identifiable, Sendable {
    let id: String
    let name: String
    let iconId: String?
    let colorId: String?
}

/// What the home picker and the list's project tags know of the projects: every chat project in the sidebar's
/// order (never the shared space, a design or an archived project).
struct AgentHomeCatalog: Equatable, Sendable {
    var projects: [AgentHomeProject] = []
    /// The chat project the runtime serves now, where an automation without an explicit home lands for a request
    /// that names none (copying an import); nil when that is the shared space.
    var onScreenProjectId: String?

    init(projects: [AgentHomeProject] = [], onScreenProjectId: String? = nil) {
        self.projects = projects
        self.onScreenProjectId = onScreenProjectId
    }

    /// `records` in the order the runtime lists them (the tree's order).
    init(records: [ChatProject], onScreenProjectId: String?) {
        self.init(
            projects: records.filter { !$0.isSharedChatSpace && $0.design == nil && !$0.isArchived }.map {
                AgentHomeProject(id: $0.id, name: $0.name, iconId: PhosphorIcons.displayId(for: $0), colorId: $0.color)
            },
            onScreenProjectId: onScreenProjectId
        )
    }

    func project(_ id: String?) -> AgentHomeProject? {
        guard let id else { return nil }
        return projects.first { $0.id == id }
    }

    /// The picker's label for a choice: the project's name, or "No project".
    func title(for choice: AgentHomeChoice) -> String {
        guard let id = choice.projectId else { return String(localized: "No project") }
        return project(id)?.name ?? id
    }

    /// A choice for a project the catalog knows; anything else is "No project".
    func choice(project id: String?) -> AgentHomeChoice {
        AgentHomeChoice(projectId: project(id)?.id)
    }

    /// The "Use in every project" row exists only without a project.
    func offersCallable(_ choice: AgentHomeChoice) -> Bool { choice.projectId == nil }
}

/// A refusal of `moveAgent` / `saveAgent` for the chosen home, worded for the person. The runtime's own text
/// stays for every refusal but one, where the person has a next step to take.
enum AgentHomeRefusal {
    static func text(for error: AgentCodedError) -> String {
        switch error.code {
        case "needs_trust": return String(localized: "Trust this automation first, then change where it is available.")
        default: return error.message
        }
    }
}

/// The automations page's filter by home project. It exists only when the list has more than one home.
enum AgentHomeFilter: Hashable, Sendable {
    case all
    case project(String)
    case noProject

    func matches(_ agent: AgentSummary) -> Bool {
        switch self {
        case .all: return true
        case .project(let id): return agent.homeProjectId == id
        case .noProject: return agent.homeProjectId == nil
        }
    }

    /// The distinct homes of `agents`, in the catalog's order, "No project" last; fewer than two means no filter.
    static func options(for agents: [AgentSummary], catalog: AgentHomeCatalog) -> [AgentHomeFilter] {
        let homes = Set(agents.map(\.homeProjectId))
        guard homes.count > 1 else { return [] }
        var result: [AgentHomeFilter] = catalog.projects.filter { homes.contains($0.id) }.map { .project($0.id) }
        let known = Set(catalog.projects.map(\.id))
        result += homes.compactMap { $0 }.filter { !known.contains($0) }.sorted().map { .project($0) }
        if homes.contains(nil) { result.append(.noProject) }
        return result
    }
}
