import Foundation

// `mokun://agent/run?name=<handle>&project=<id>&text=<input>`: start an agent from
// outside the app (a shortcut, a script, a web page). Parsing and the per-agent
// "allow links" memory are pure; the app asks once per agent before the first
// link runs it.

struct AgentDeepLink: Equatable, Sendable {
    let name: String
    let projectId: String?
    let text: String?
    /// The project the runtime resolved the agent in (the raw `project` parameter is only a hint).
    var resolvedProjectId: String?
    /// The definition's `trustDigest` when the link was received: consent holds for that definition only.
    var digest: String?
    /// Where the definition comes from (`project`, `user`, an import): a project file and an import of the same handle are different agents.
    var source: String?
    /// The agent's trust gate when the link was received.
    var trust: AgentTrust

    init(name: String, projectId: String?, text: String?, resolvedProjectId: String? = nil, digest: String? = nil, trust: AgentTrust = .trusted, source: String? = nil) {
        self.name = name
        self.projectId = projectId
        self.text = text
        self.resolvedProjectId = resolvedProjectId
        self.digest = digest
        self.trust = trust
        self.source = source
    }

    /// The project a run starts in: the runtime-resolved one, else the link's hint.
    var runProjectId: String? { resolvedProjectId?.nilIfEmpty ?? projectId }

    /// What the memory is keyed by: one agent of one runtime-resolved project.
    var consentKey: String { AgentLinkConsent.key(name: name, projectId: resolvedProjectId ?? projectId, source: source) }
}

enum AgentEditorProject {
    /// The chat project to switch to before an agent's editor opens: the agent's own, when it is not the active one.
    static func switchTarget(agentProjectId: String?, activeProjectId: String?) -> String? {
        guard let id = agentProjectId?.nilIfEmpty, id != activeProjectId else { return nil }
        return id
    }
}

/// What the runtime says about the agent a link names.
struct AgentLinkTarget: Equatable, Sendable {
    var projectId: String
    var trustDigest: String?
    var source: String?
    /// An untrusted or changed agent does not run from a link; the person reviews it first.
    var trust: AgentTrust = .trusted

    /// The listed agent a link names, with the project it lives in (the listing's own answer first, the status' last).
    static func resolve(name: String, projectId: String?, in result: AgentListResult, statusAgents: [AgentsStatus.Entry]) -> AgentLinkTarget? {
        guard let agent = result.agents.first(where: { $0.name.caseInsensitiveCompare(name) == .orderedSame }) else { return nil }
        let listed = statusAgents.first { $0.name.caseInsensitiveCompare(name) == .orderedSame }?.projectId
        return AgentLinkTarget(
            projectId: agent.projectId?.nilIfEmpty ?? projectId?.nilIfEmpty ?? result.projectId?.nilIfEmpty ?? listed ?? "",
            trustDigest: agent.trustDigest,
            source: agent.source,
            trust: agent.trust
        )
    }
}

enum AgentDeepLinkProblem: Error, Equatable, Sendable {
    case notAnAgentLink
    case missingName
    case invalidName(String)

    var message: String {
        switch self {
        case .notAnAgentLink: return String(localized: "This link is not one Mokun can open.")
        case .missingName: return String(localized: "The link names no automation.")
        case .invalidName(let name): return String(localized: "“\(name)” is not an automation handle.")
        }
    }
}

enum AgentDeepLinkParser {
    static let scheme = "mokun"
    /// Characters of `text` a link may carry. @provenance cap: far above any real hand-off input; the dialog shows all of it.
    static let maxTextLength = 4000
    /// The handle shape of `contracts/agent-deep-link.json`: a link is read without asking a runtime.
    private static let handlePattern = "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$"

    static func parse(_ url: URL) -> Result<AgentDeepLink, AgentDeepLinkProblem> {
        guard url.scheme?.lowercased() == scheme,
              url.host(percentEncoded: false)?.lowercased() == "agent",
              url.path(percentEncoded: false).trimmingCharacters(in: CharacterSet(charactersIn: "/")).lowercased() == "run",
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        else { return .failure(.notAnAgentLink) }
        let items = components.queryItems ?? []
        func value(_ key: String) -> String? {
            items.first { $0.name == key }?.value?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        }
        guard let name = value("name") else { return .failure(.missingName) }
        guard name.range(of: handlePattern, options: .regularExpression) != nil else { return .failure(.invalidName(name)) }
        return .success(AgentDeepLink(name: name, projectId: value("project"), text: value("text").map { String($0.prefix(maxTextLength)) }))
    }
}

/// Agents the user allowed to be started by a link, remembered across launches. A
/// consent holds for one agent of one resolved project and one definition digest;
/// a link that carries text is never covered by it.
struct AgentLinkConsent {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    /// The handle comes last: revoking an agent matches every key that ends in `|handle`.
    static func key(name: String, projectId: String?, source: String? = nil) -> String {
        "\(projectId ?? "")|\(source ?? "")|\(name.lowercased())"
    }

    /// Consent key → the digest it was given for ("" for an agent without one).
    private var allowed: [String: String] {
        defaults.dictionary(forKey: MokunDefaultsKey.agentLinkConsent) as? [String: String] ?? [:]
    }

    func isAllowed(_ link: AgentDeepLink) -> Bool {
        link.text == nil && allowed[link.consentKey] == (link.digest ?? "")
    }

    func hasConsent(forAgent name: String) -> Bool {
        let suffix = "|" + name.lowercased()
        return allowed.keys.contains { $0.hasSuffix(suffix) }
    }

    func allow(_ link: AgentDeepLink) {
        var next = allowed
        next[link.consentKey] = link.digest ?? ""
        defaults.set(next, forKey: MokunDefaultsKey.agentLinkConsent)
    }

    func revoke(_ link: AgentDeepLink) {
        var next = allowed
        next.removeValue(forKey: link.consentKey)
        defaults.set(next, forKey: MokunDefaultsKey.agentLinkConsent)
    }

    /// Every project's consent for this agent name (the editor's "Stop allowing links", a deleted agent).
    func revoke(agent name: String) {
        let suffix = "|" + name.lowercased()
        defaults.set(allowed.filter { !$0.key.hasSuffix(suffix) }, forKey: MokunDefaultsKey.agentLinkConsent)
    }
}
