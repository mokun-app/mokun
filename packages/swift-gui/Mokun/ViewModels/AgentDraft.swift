import Foundation

/// The editor's form state: one agent definition as the user is writing it.
struct AgentDraft: Equatable {
    var name = ""
    var title = ""
    /// Kept from the saved file; a new agent's description is its title.
    var description = ""
    var prompt = ""
    var model: AgentModelRef?
    /// Thinking level id of the run chat; nil follows the app setting (the key is removed from the file).
    var thinking: String?
    var triggers: [AgentTrigger] = []
    var grants: [String] = []
    /// Ids of the installed skills every run loads; empty removes the key from the file.
    var skills: [String] = []
    /// Tool names exactly as the file spells them; nil leaves the file's value alone.
    var tools: [String]?
    /// `same`: every run lands in one persistent run chat; `new`: a chat per run.
    var session = "new"
    /// Where the answer goes besides the run chat (`file`).
    var deliver: [String] = []
    /// `agent` (a model works) or `script` (the command runs, no model).
    var mode = "agent"
    var script = ""
    /// Name of the saved browser flow an agent-mode run replays first; nil for none (the key is removed from the file).
    var workflow: String?
    /// Triggers (by `AgentTrigger.id`) that already ran once; shown as done.
    var spentTriggerIds: Set<String> = []
    /// What the last preflight found wrong (display; "Check now" refreshes it).
    var diagnostics: [AgentDiagnostic] = []
    /// nil keeps the runtime default.
    var notifyMode: AgentNotifyMode?
    /// The notify mode the runtime computed for the saved agent (display only); nil for an agent never saved.
    var runtimeNotifyMode: AgentNotifyMode?
    /// The runtime's verdict that the saved grants cover the saved command; nil until it said (`scriptGrantState`).
    var scriptGranted: Bool?
    /// Grant rule → words a person reads (display only).
    var grantLabels: [String: String] = [:]
    /// Grant rule → epoch ms of the latest run that used it (display only).
    var grantLastUsedAt: [String: Double] = [:]
    /// Broader read rules the user's repeated allowed reads suggest (display only).
    var grantSuggestions: [AgentGrantSuggestion] = []
    /// `AgentTrigger.id` → the runtime's wording of that trigger (display only).
    var triggerSummaries: [String: String] = [:]
    /// The agent's own pause (display; `setAgentPaused` writes it).
    var paused = false
    /// Whether the user vouched for the file (display; `trustAgentDefinition` records it).
    var trust: AgentTrust = .trusted
    var trustDigest: String?
    /// Where the automation is at home and who can call it (chat tab); the file's folder follows from it.
    var home = AgentHomeChoice()
    /// The home the saved file is at: the editor writes edits there, and a different `home` is a move.
    var savedHome: AgentHomeChoice?
    /// The project key the runtime addresses the saved agent by (`AgentSummary.projectId`); nil in a code runtime.
    var projectKey: String?
    /// The file's folder; "callable" is `user`, everything else lives with a project.
    var scope: AgentScope {
        get { home.scope }
        set { home = AgentHomeChoice(projectId: nil, callable: newValue == .user) }
    }
    /// The handle follows the runtime's suggestion for the title until the user types into it.
    var nameWasEdited = false
    /// Handle of the saved agent; nil while the agent is new.
    var savedName: String?

    var isNew: Bool { savedName == nil }

    var usesScript: Bool {
        get { mode == "script" }
        set { mode = newValue ? "script" : "agent" }
    }

    /// A script run has no model to start after a flow; the picker is for agent mode only.
    var offersFlow: Bool { !usesScript }

    var continuesInOneChat: Bool {
        get { session == "same" }
        set { session = newValue ? "same" : "new" }
    }

    var savesAsFile: Bool {
        get { deliver.contains("file") }
        set { deliver = newValue ? AgentGrantRules.adding("file", to: deliver) : deliver.filter { $0 != "file" } }
    }

    var trimmedScript: String { script.trimmingCharacters(in: .whitespacesAndNewlines) }

    init() {}

    init(editing agent: AgentSummary) {
        name = agent.name
        title = agent.title
        description = agent.description
        prompt = agent.prompt
        model = agent.model
        thinking = agent.thinking
        triggers = agent.triggers
        grants = agent.grants
        skills = agent.skills
        tools = agent.tools
        session = agent.session
        deliver = agent.deliver
        mode = agent.mode
        script = agent.script ?? ""
        workflow = agent.workflow
        diagnostics = agent.diagnostics
        spentTriggerIds = Set(agent.doneTriggers.compactMap { agent.triggers.indices.contains($0) ? agent.triggers[$0].id : nil })
        notifyMode = AgentNotifyMode.declared(agent.notify)
        runtimeNotifyMode = AgentNotifyMode(rawValue: agent.notifyMode)
        scriptGranted = agent.scriptGranted
        grantLabels = AgentGrantText.labels(agent.grantLabels)
        grantLastUsedAt = agent.grantLastUsedAt
        grantSuggestions = agent.grantSuggestions
        for (trigger, summary) in zip(agent.triggers, agent.triggerSummaries) where !summary.isEmpty {
            triggerSummaries[trigger.id] = summary
        }
        paused = agent.paused
        trust = agent.trust
        trustDigest = agent.trustDigest
        home = AgentHomeChoice(agent)
        savedHome = agent.writeScope == nil ? nil : home
        projectKey = agent.projectId
        nameWasEdited = true
        savedName = agent.writeScope == nil ? nil : agent.name
    }

    /// The file body: the instructions; a script agent has none, so its title stands in (the file needs a body).
    private var bodyText: String {
        let text = prompt.trimmingCharacters(in: .whitespacesAndNewlines)
        guard text.isEmpty, usesScript else { return text }
        let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? self.name : name
    }

    /// The `definition` of `saveAgent`: managed fields always present, so a cleared field is removed from the file.
    func definition() -> [String: Any] {
        let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedDescription = description.trimmingCharacters(in: .whitespacesAndNewlines)
        var object: [String: Any] = [
            "name": name,
            "description": trimmedDescription.isEmpty ? (trimmedTitle.isEmpty ? name : trimmedTitle) : trimmedDescription,
            "prompt": bodyText,
            "title": trimmedTitle,
            "triggers": triggers.map(\.json),
            "grants": grants,
            "skills": skills,
            // `new` and an empty list remove the key from the file.
            "session": continuesInOneChat ? "same" : "new",
            "deliver": deliver,
            "mode": usesScript ? "script" : "agent"
        ]
        if let tools { object["tools"] = tools }
        if usesScript { object["script"] = trimmedScript }
        object["model"] = model.map { ["provider": $0.provider, "id": $0.id] as [String: Any] } ?? NSNull()
        object["thinking"] = thinking ?? NSNull()
        object["workflow"] = usesScript ? NSNull() : (workflow ?? NSNull())
        if let notifyMode { object["notify"] = ["mode": notifyMode.rawValue] }
        return object
    }
}

/// A failed action of the editor. The kind names the action: the card is titled by it and the next success of
/// that kind clears it, so a failed pause is not shown as a failed save and a later save does not hide it.
struct AgentEditorFailure: Equatable {
    /// `scriptGrant` is a refused "Allow this command": shown under the script, not at the top of the page.
    enum Kind: Equatable { case save, run, pause, check, grants, scriptGrant, trust, dryRun }

    let kind: Kind
    let message: String

    var title: String {
        switch kind {
        case .save: return String(localized: "Couldn't save")
        case .run: return String(localized: "Couldn't start the run")
        case .pause: return String(localized: "Couldn't change the pause")
        case .check: return String(localized: "Couldn't check the automation")
        case .grants, .scriptGrant: return String(localized: "Couldn't change what is allowed when unattended")
        case .trust: return String(localized: "Couldn't trust the automation")
        case .dryRun: return String(localized: "Dry run problem")
        }
    }
}

/// Why the draft cannot be saved yet; nil when it can.
enum AgentDraftProblem: Equatable {
    /// The handle: nil while there is none, else the runtime's reason it cannot be saved.
    case name(String?)
    case title
    case instruction
    case script
    case folderMissing
}
