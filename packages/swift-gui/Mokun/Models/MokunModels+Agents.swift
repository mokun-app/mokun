import Foundation

// Wire shapes of the agent routes (`agent/agent-runs/agents-wire.ts`). Agents are
// definition files the runtime owns; the Mac only displays and edits them.

enum AgentScope: String, Codable, Hashable, Sendable {
    /// `<project root>/.mokun/agents` (runs in that project).
    case project
    /// App-wide (`<configDir>/agents`, runs in the shared chat project).
    case user
}

enum AgentScheduleEvery: String, CaseIterable, Codable, Hashable, Sendable {
    case hour, day, weekday, week
    /// One slot: `at` is a local "YYYY-MM-DDTHH:MM".
    case once
    /// A five-field expression in `cron`.
    case cron
}

enum AgentWeekday: String, CaseIterable, Codable, Hashable, Sendable {
    case mon, tue, wed, thu, fri, sat, sun

    /// Index into `Calendar.shortWeekdaySymbols` (Sunday first).
    var calendarIndex: Int {
        switch self {
        case .sun: return 0
        case .mon: return 1
        case .tue: return 2
        case .wed: return 3
        case .thu: return 4
        case .fri: return 5
        case .sat: return 6
        }
    }
}

struct AgentSchedule: Codable, Hashable, Sendable {
    var every: AgentScheduleEvery
    /// Local wall-clock "HH:MM". For `hour` it anchors the series.
    var at: String
    /// Hour interval (1...23), only with `every: hour`.
    var hours: Int?
    /// Only with `every: week`.
    var days: [AgentWeekday]?
    /// Only with `every: cron`.
    var cron: String?

    init(every: AgentScheduleEvery, at: String, hours: Int? = nil, days: [AgentWeekday]? = nil, cron: String? = nil) {
        self.every = every
        self.at = at
        self.hours = hours
        self.days = days
        self.cron = cron
    }

    private enum WireKeys: String, CodingKey { case every, at, hours, days, cron }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: WireKeys.self)
        every = try c.decode(AgentScheduleEvery.self, forKey: .every)
        // A cron trigger has no clock time.
        at = (try? c.decodeIfPresent(String.self, forKey: .at)) ?? ""
        hours = try? c.decodeIfPresent(Int.self, forKey: .hours)
        days = try? c.decodeIfPresent([AgentWeekday].self, forKey: .days)
        cron = try? c.decodeIfPresent(String.self, forKey: .cron)
    }
}

struct AgentFolderTrigger: Codable, Hashable, Sendable {
    var path: String
    var pattern: String?
    var recursive: Bool?
}

/// A trigger this client cannot edit (a kind or shape a newer runtime adds). It
/// is shown read-only and written back exactly as the runtime sent it.
struct AgentOpaqueTrigger: Hashable, Sendable {
    /// The object as sorted-key JSON text (Hashable and Sendable without `Any`).
    let jsonText: String

    init(jsonText: String) { self.jsonText = jsonText }

    init(object: [String: Any]) {
        let data = (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data("{}".utf8)
        jsonText = String(decoding: data, as: UTF8.self)
    }

    var object: [String: Any] {
        (try? JSONSerialization.jsonObject(with: Data(jsonText.utf8))) as? [String: Any] ?? [:]
    }
}

/// The trigger kinds this client edits (schedule, folder); anything else is kept as `.opaque`.
enum AgentTrigger: Hashable, Sendable, Identifiable {
    case schedule(AgentSchedule)
    case folder(AgentFolderTrigger)
    case opaque(AgentOpaqueTrigger)

    var id: String {
        switch self {
        case .schedule(let s):
            return "schedule|\(s.every.rawValue)|\(s.at)|\(s.hours ?? 0)|\((s.days ?? []).map(\.rawValue).joined(separator: ","))|\(s.cron ?? "")"
        case .folder(let f):
            return "folder|\(f.path)|\(f.pattern ?? "")|\(f.recursive == true)"
        case .opaque(let o):
            return "opaque|\(o.jsonText)"
        }
    }

    /// A schedule or a folder: it fires only while Mokun is running.
    var needsMokunRunning: Bool {
        switch self {
        case .schedule, .folder: return true
        case .opaque: return false
        }
    }

    /// The form can change this trigger.
    var isEditable: Bool {
        if case .opaque = self { return false }
        return true
    }

    var systemImage: String {
        switch self {
        case .schedule: return "clock"
        case .folder: return "folder"
        case .opaque: return "questionmark.circle"
        }
    }

    /// The wire object the writer expects (`kind` plus the kind's fields).
    var json: [String: Any] {
        switch self {
        case .schedule(let s):
            var object: [String: Any] = ["kind": "schedule", "every": s.every.rawValue]
            if s.every != .cron { object["at"] = s.at }
            if s.every == .cron, let cron = s.cron { object["cron"] = cron }
            if s.every == .hour, let hours = s.hours { object["hours"] = hours }
            if s.every == .week, let days = s.days { object["days"] = days.map(\.rawValue) }
            return object
        case .folder(let f):
            var object: [String: Any] = ["kind": "folder", "path": f.path]
            if let pattern = f.pattern, !pattern.isEmpty { object["pattern"] = pattern }
            if f.recursive == true { object["recursive"] = true }
            return object
        case .opaque(let o):
            return o.object
        }
    }
}

extension AgentTrigger: Decodable {
    private enum CodingKeys: String, CodingKey { case kind }

    init(from decoder: Decoder) throws {
        let kind = try? decoder.container(keyedBy: CodingKeys.self).decode(String.self, forKey: .kind)
        switch kind {
        case "schedule": self = (try? .schedule(AgentSchedule(from: decoder))) ?? Self.keep(decoder)
        case "folder": self = (try? .folder(AgentFolderTrigger(from: decoder))) ?? Self.keep(decoder)
        default: self = Self.keep(decoder)
        }
    }

    /// The trigger as the runtime sent it, for a kind or shape the form does not know.
    private static func keep(_ decoder: Decoder) -> AgentTrigger {
        let raw = (try? AnyCodable(from: decoder).value) as? [String: Any] ?? [:]
        return .opaque(AgentOpaqueTrigger(object: raw))
    }
}

struct AgentModelRef: Codable, Hashable, Sendable {
    var provider: String
    var id: String
}

struct AgentNotify: Codable, Hashable, Sendable {
    /// `always`, `when_result` or `never`.
    var mode: String?
    /// Legacy mirror of `mode` (`always` = true, `never` = false).
    var done: Bool?
}

enum AgentRunStatus: String, Codable, Hashable, Sendable {
    case running, waiting, completed, failed, cancelled, skipped
    /// The preflight failed: the run never started and has no chat.
    case blocked
    /// A status a newer runtime adds: kept, shown neutrally.
    case unknown

    init(from decoder: Decoder) throws {
        self = Self(rawValue: (try? decoder.singleValueContainer().decode(String.self)) ?? "") ?? .unknown
    }
}

/// A fact that stopped an unattended start (`AgentDiagnosticWire`): a runtime `code` and its `subject` (model, MCP server or folder).
struct AgentDiagnostic: Codable, Hashable, Sendable {
    let code: String
    let subject: String

    init(code: String, subject: String = "") {
        self.code = code
        self.subject = subject
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        code = try c.decode(String.self, forKey: .code)
        subject = (try? c.decodeIfPresent(String.self, forKey: .subject)) ?? ""
    }

    /// A list that drops entries it cannot read.
    static func lossy(_ list: [Lossy<AgentDiagnostic>]?) -> [AgentDiagnostic] { list?.compactMap(\.value) ?? [] }
}

enum AgentRunTrigger: String, Codable, Hashable, Sendable {
    case mention, schedule, folder, manual, test
    /// Started from outside the app (`mokun agent run`, a deep link).
    case external
    /// A start kind a newer runtime adds: kept, shown neutrally.
    case unknown

    init(from decoder: Decoder) throws {
        self = Self(rawValue: (try? decoder.singleValueContainer().decode(String.self)) ?? "") ?? .unknown
    }
}

/// Whether the user vouched for the file's grants, script and triggers (`AgentSummaryWire.trust`).
enum AgentTrust: Hashable, Sendable {
    case trusted, untrusted, changed

    /// An absent value counts as trusted (an older runtime has no gate); a value
    /// this build does not know needs the user's trust.
    init(wire: String?) {
        switch wire {
        case nil, "trusted": self = .trusted
        case "changed": self = .changed
        default: self = .untrusted
        }
    }

    var needsTrust: Bool { self != .trusted }
}

struct AgentLastRun: Codable, Hashable, Sendable {
    let sessionId: String
    let status: AgentRunStatus
    /// Epoch milliseconds.
    let startedAt: Double
}

/// A grant rule with the words a person reads for it (`AgentGrantLabelWire`).
struct AgentGrantLabel: Codable, Hashable, Sendable {
    let rule: String
    let label: String
}

/// One agent as the Agents page shows it (`AgentSummaryWire`).
struct AgentSummary: Decodable, Hashable, Sendable, Identifiable {
    let name: String
    /// The project the agent's calls address (absent from an older runtime): the home project's id, the shared
    /// chat space's for an automation without one; nil in a code runtime.
    var projectId: String?
    /// The chat project the automation is at home in; nil is "No project".
    var homeProjectId: String? = nil
    var homeProjectName: String? = nil
    /// The `@` handle also works in the chats of other projects (only without a home project).
    var callable: Bool = false
    var title: String
    var description: String
    var prompt: String
    /// `project`, `user`, or a read-only import source (`claude-project`, …).
    var source: String
    var readOnly: Bool
    var path: String
    var tools: [String]?
    var model: AgentModelRef?
    /// Thinking level id of the run chat; nil follows the app setting.
    var thinking: String?
    var triggers: [AgentTrigger]
    var grants: [String]
    /// The same rules with their labels (`grants` order).
    var grantLabels: [AgentGrantLabel]
    /// Grant rule → epoch ms of the latest run that used it; a grant no run used has no entry.
    var grantLastUsedAt: [String: Double] = [:]
    /// Broader read rules the user's repeated allowed reads suggest.
    var grantSuggestions: [AgentGrantSuggestion] = []
    /// The runtime's one-line wording of each of `triggers`, in order, in the language asked for.
    var triggerSummaries: [String] = []
    var notify: AgentNotify?
    /// Effective notification mode: `always`, `when_result` or `never`.
    var notifyMode: String
    /// The agent's own pause (the global one is `AgentsStatus.paused`).
    var paused: Bool
    /// ISO 8601 time of the next scheduled run.
    var nextRunAt: String?
    var lastRun: AgentLastRun?
    var waiting: Bool
    /// Indices (into `triggers`) of `once` triggers that already fired.
    var doneTriggers: [Int]
    /// `new` (a chat per run) or `same` (one persistent run chat).
    var session: String
    /// `agent` or `script` (the run executes `script` in the sandbox, no model).
    var mode: String
    var script: String?
    /// Where the answer goes besides the chat (`file`).
    var deliver: [String]
    /// Ids of the installed skills every run loads; empty when none.
    var skills: [String]
    /// What the last preflight found wrong under the current definition.
    var diagnostics: [AgentDiagnostic]
    /// The latest occurrence that did not run and has no later run.
    var didNotRun: AgentDidNotRun?
    /// Triggers that fired and wait to start.
    var pending: [AgentPending] = []
    /// Script agents: the saved grants cover the saved command (the runtime's verdict). nil = the runtime did not say.
    var scriptGranted: Bool?
    /// The trust gate of repo files: untrusted or changed agents do not run unattended.
    var trust: AgentTrust = .trusted
    /// What `trustAgentDefinition` must echo (a digest of grants, script, triggers and mode).
    var trustDigest: String?
    /// The saved browser flow an agent-mode run replays before the model starts; nil for none.
    var workflow: String?

    /// One per file: the same handle may exist in several homes.
    var id: String { "\(source)|\(projectId ?? "")|\(name)" }

    /// The scope a save or grant addresses; nil for read-only imports.
    var writeScope: AgentScope? { AgentScope(rawValue: source) }

    private enum CodingKeys: String, CodingKey {
        case name, projectId, homeProjectId, homeProjectName, callable, title, description, prompt, source, readOnly, path, tools, model, thinking
        case triggers, grants, grantLabels, grantLastUsedAt, grantSuggestions, notify, notifyMode, paused, nextRunAt, lastRun, waiting
        case session, deliver, skills, diagnostics, doneTriggers, mode, script, trust, trustDigest
        case didNotRun, pending, scriptGranted, workflow
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        projectId = (try? c.decodeIfPresent(String.self, forKey: .projectId)).flatMap { $0.isEmpty ? nil : $0 }
        title = (try? c.decodeIfPresent(String.self, forKey: .title)) ?? name
        description = (try? c.decodeIfPresent(String.self, forKey: .description)) ?? ""
        prompt = (try? c.decodeIfPresent(String.self, forKey: .prompt)) ?? ""
        source = (try? c.decodeIfPresent(String.self, forKey: .source)) ?? "project"
        homeProjectId = (try? c.decodeIfPresent(String.self, forKey: .homeProjectId)).flatMap { $0.isEmpty ? nil : $0 }
        homeProjectName = (try? c.decodeIfPresent(String.self, forKey: .homeProjectName)).flatMap { $0.isEmpty ? nil : $0 }
        callable = (try? c.decodeIfPresent(Bool.self, forKey: .callable)) ?? (source == "user")
        readOnly = (try? c.decodeIfPresent(Bool.self, forKey: .readOnly)) ?? false
        path = (try? c.decodeIfPresent(String.self, forKey: .path)) ?? ""
        tools = try? c.decodeIfPresent([String].self, forKey: .tools)
        model = try? c.decodeIfPresent(AgentModelRef.self, forKey: .model)
        thinking = (try? c.decodeIfPresent(String.self, forKey: .thinking)).flatMap { $0.isEmpty ? nil : $0 }
        let wired = (try? c.decode([LossyTrigger].self, forKey: .triggers)) ?? []
        triggers = wired.compactMap(\.value)
        triggerSummaries = wired.filter { $0.value != nil }.map(\.summary)
        grantSuggestions = (try? c.decodeIfPresent([AgentGrantSuggestion].self, forKey: .grantSuggestions)) ?? []
        grants = (try? c.decodeIfPresent([String].self, forKey: .grants)) ?? []
        grantLabels = (try? c.decodeIfPresent([AgentGrantLabel].self, forKey: .grantLabels)) ?? []
        grantLastUsedAt = (try? c.decodeIfPresent([String: Double].self, forKey: .grantLastUsedAt)) ?? [:]
        notify = try? c.decodeIfPresent(AgentNotify.self, forKey: .notify)
        notifyMode = (try? c.decodeIfPresent(String.self, forKey: .notifyMode)) ?? notify?.mode ?? "always"
        paused = (try? c.decodeIfPresent(Bool.self, forKey: .paused)) ?? false
        nextRunAt = try? c.decodeIfPresent(String.self, forKey: .nextRunAt)
        lastRun = try? c.decodeIfPresent(AgentLastRun.self, forKey: .lastRun)
        waiting = (try? c.decodeIfPresent(Bool.self, forKey: .waiting)) ?? false
        doneTriggers = (try? c.decodeIfPresent([Int].self, forKey: .doneTriggers)) ?? []
        session = (try? c.decodeIfPresent(String.self, forKey: .session)) ?? "new"
        mode = (try? c.decodeIfPresent(String.self, forKey: .mode)) ?? "agent"
        script = try? c.decodeIfPresent(String.self, forKey: .script)
        deliver = (try? c.decodeIfPresent([String].self, forKey: .deliver)) ?? []
        skills = (try? c.decodeIfPresent([String].self, forKey: .skills)) ?? []
        diagnostics = AgentDiagnostic.lossy(try? c.decodeIfPresent([Lossy<AgentDiagnostic>].self, forKey: .diagnostics))
        didNotRun = try? c.decodeIfPresent(AgentDidNotRun.self, forKey: .didNotRun)
        pending = c.decodeLossy(AgentPending.self, forKey: .pending)
        scriptGranted = try? c.decodeIfPresent(Bool.self, forKey: .scriptGranted)
        trust = AgentTrust(wire: try? c.decodeIfPresent(String.self, forKey: .trust))
        trustDigest = try? c.decodeIfPresent(String.self, forKey: .trustDigest)
        workflow = (try? c.decodeIfPresent(String.self, forKey: .workflow)).flatMap { $0.isEmpty ? nil : $0 }
    }

    init(
        name: String,
        projectId: String? = nil,
        homeProjectId: String? = nil,
        homeProjectName: String? = nil,
        callable: Bool? = nil,
        title: String,
        description: String = "",
        prompt: String = "",
        source: String = "project",
        readOnly: Bool = false,
        path: String = "",
        tools: [String]? = nil,
        model: AgentModelRef? = nil,
        thinking: String? = nil,
        triggers: [AgentTrigger] = [],
        grants: [String] = [],
        grantLabels: [AgentGrantLabel] = [],
        notify: AgentNotify? = nil,
        notifyMode: String = "always",
        paused: Bool = false,
        nextRunAt: String? = nil,
        lastRun: AgentLastRun? = nil,
        waiting: Bool = false,
        doneTriggers: [Int] = [],
        session: String = "new",
        mode: String = "agent",
        script: String? = nil,
        deliver: [String] = [],
        skills: [String] = [],
        diagnostics: [AgentDiagnostic] = [],
        trust: AgentTrust = .trusted,
        trustDigest: String? = nil,
        didNotRun: AgentDidNotRun? = nil,
        pending: [AgentPending] = [],
        scriptGranted: Bool? = nil,
        workflow: String? = nil
    ) {
        self.workflow = workflow
        self.didNotRun = didNotRun
        self.pending = pending
        self.scriptGranted = scriptGranted
        self.trust = trust
        self.trustDigest = trustDigest
        self.name = name
        self.projectId = projectId
        self.homeProjectId = homeProjectId
        self.homeProjectName = homeProjectName
        self.callable = callable ?? (source == "user")
        self.title = title
        self.description = description
        self.prompt = prompt
        self.source = source
        self.readOnly = readOnly
        self.path = path
        self.tools = tools
        self.model = model
        self.thinking = thinking
        self.triggers = triggers
        self.grants = grants
        self.grantLabels = grantLabels
        self.notify = notify
        self.notifyMode = notifyMode
        self.paused = paused
        self.nextRunAt = nextRunAt
        self.lastRun = lastRun
        self.waiting = waiting
        self.doneTriggers = doneTriggers
        self.session = session
        self.mode = mode
        self.script = script
        self.deliver = deliver
        self.skills = skills
        self.diagnostics = diagnostics
    }

    private struct LossyTrigger: Decodable {
        let value: AgentTrigger?
        let summary: String
        init(from decoder: Decoder) throws {
            value = try? AgentTrigger(from: decoder)
            summary = AgentTriggerSummary.read(decoder)
        }
    }
}

struct AgentRunInfo: Decodable, Hashable, Sendable, Identifiable {
    let sessionId: String
    let agent: String
    let trigger: AgentRunTrigger
    let startedAt: Double
    let status: AgentRunStatus
    /// A chat exists behind the record; nil from a runtime that does not say (`AgentRunStatus.hasChat` then).
    var hasChat: Bool?
    var endedAt: Double?
    var openedAt: Double?
    var archived: Bool?
    var scheduledFor: String?
    var error: String?
    /// A skip record stands for this many identical skips in a row.
    var skipCount: Int?
    /// Ended on "nothing new": no notification, never unread.
    var quiet: Bool?
    var notifyMode: String?
    /// A blocked run: what the preflight found.
    var problems: [AgentDiagnostic]?
    /// Library ref of the file the answer was delivered to.
    var deliveredFile: String?
    /// The answer could not be delivered; the run counts as a problem.
    var deliveryError: String?
    /// Grant rules that allowed a call of this run.
    var usedGrants: [String]?
    /// A dry run: write- and delete-class tools were not run.
    var dryRun: Bool?
    /// Dry run: what the agent would have done, in order.
    var wouldDo: [AgentWouldDo]?
    /// Dry run: rules that cover what the run used and the agent's grants do not.
    var neededGrants: [String]?

    var id: String { sessionId }
}

/// `listAgents` result.
struct AgentListResult: Decodable, Sendable {
    var projectId: String?
    var agents: [AgentSummary]

    private enum CodingKeys: String, CodingKey { case projectId, agents }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        projectId = try c.decodeIfPresent(String.self, forKey: .projectId)
        agents = c.decodeLossy(AgentSummary.self, forKey: .agents)
    }
}

/// A bundled template of `listAgentTemplates` (`AgentTemplateWire`), in the client's UI language.
struct BundledAgentTemplate: Decodable, Hashable, Sendable, Identifiable {
    let id: String
    /// `work`, `documents`, `learning`, `home`, `watchers` or `on_call`; a newer one reads as is.
    var category: String
    var handle: String
    var title: String
    var description: String
    var instruction: String
    var triggers: [AgentTrigger]
    /// The runtime's one-line wording of each of `triggers`, in order.
    var triggerSummaries: [String] = []
    var tools: [String]
    var grants: [String]
    var notifyMode: String
    var session: String
    var deliver: [String]
    /// MCP catalog connector ids the template works better with.
    var connectors: [String]
    /// What the user still fills in: `folder`, `time` or `text`.
    var setup: [String]
    /// The folder text the trigger path and the `Read(...)` grant are written for; "Use template" replaces exactly this with the picked folder.
    var grantFolder: String?

    private enum CodingKeys: String, CodingKey {
        case id, category, handle, title, description, instruction, triggers, tools, grants
        case notifyMode, session, deliver, connectors, setup, grantFolder
    }

    /// A template or draft only offers triggers the form can edit.
    private struct LossyTrigger: Decodable {
        let value: AgentTrigger?
        let summary: String
        init(from decoder: Decoder) throws {
            value = (try? AgentTrigger(from: decoder)).flatMap { $0.isEditable ? $0 : nil }
            summary = AgentTriggerSummary.read(decoder)
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        handle = try c.decode(String.self, forKey: .handle)
        title = try c.decode(String.self, forKey: .title)
        instruction = try c.decode(String.self, forKey: .instruction)
        category = (try? c.decodeIfPresent(String.self, forKey: .category)) ?? "work"
        description = (try? c.decodeIfPresent(String.self, forKey: .description)) ?? ""
        let wired = (try? c.decode([LossyTrigger].self, forKey: .triggers)) ?? []
        triggers = wired.compactMap(\.value)
        triggerSummaries = wired.filter { $0.value != nil }.map(\.summary)
        tools = (try? c.decodeIfPresent([String].self, forKey: .tools)) ?? []
        grants = (try? c.decodeIfPresent([String].self, forKey: .grants)) ?? []
        notifyMode = (try? c.decodeIfPresent(String.self, forKey: .notifyMode)) ?? "always"
        session = (try? c.decodeIfPresent(String.self, forKey: .session)) ?? "new"
        deliver = (try? c.decodeIfPresent([String].self, forKey: .deliver)) ?? []
        connectors = (try? c.decodeIfPresent([String].self, forKey: .connectors)) ?? []
        setup = (try? c.decodeIfPresent([String].self, forKey: .setup)) ?? []
        grantFolder = (try? c.decodeIfPresent(String.self, forKey: .grantFolder)).flatMap { $0.isEmpty ? nil : $0 }
    }
}

/// `listAgentTemplates` result.
struct AgentTemplateListResult: Decodable, Sendable {
    var templates: [BundledAgentTemplate]

    private enum CodingKeys: String, CodingKey { case templates }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        templates = c.decodeLossy(BundledAgentTemplate.self, forKey: .templates)
    }
}

/// `getChatAgentSeed` result: the chat's true first user message and the tools it used.
struct ChatAgentSeed: Decodable, Hashable, Sendable {
    var firstUserMessage: String?
    var toolNames: [String]

    private enum CodingKeys: String, CodingKey { case firstUserMessage, toolNames }

    init(firstUserMessage: String? = nil, toolNames: [String] = []) {
        self.firstUserMessage = firstUserMessage
        self.toolNames = toolNames
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        firstUserMessage = try? c.decodeIfPresent(String.self, forKey: .firstUserMessage)
        toolNames = (try? c.decodeIfPresent([String].self, forKey: .toolNames)) ?? []
    }
}
