// Wire shapes of the agent permission editor and the describe-to-draft route
// (`describeAgentGrants`, `editAgentGrants`, `draftAgent`), decoded tolerantly.
import Foundation

/// How a tool or rule family may act: it only reads, it changes things, or it can remove things.
enum AgentToolAccess: String, Decodable, Hashable, Sendable {
    case read, write, delete

    /// An access class this build does not know reads as the most dangerous one.
    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = Self(rawValue: raw) ?? .delete
    }
}

/// What an MCP server says about one of its tools. A claim the server makes, never a class Mokun trusts.
enum AgentToolHint: String, Codable, Hashable, Sendable {
    case reads, destructive

    var caption: String {
        switch self {
        case .reads: return String(localized: "The server says it only reads.")
        case .destructive: return String(localized: "The server says it deletes or overwrites.")
        }
    }
}

/// A dry run's question about one MCP tool: `allowed: true` runs it for real, `false` skips it.
/// `argsSummary` comes with the Agents status, not with the chat's own pending permission.
struct AgentDryRunAsk: Codable, Hashable, Sendable {
    var hint: AgentToolHint?
    var argsSummary: String?

    /// "Simulation: run <tool label> for real?"; the one wording of the question on every surface.
    static func title(tool: String) -> String {
        String(localized: "Simulation: run \(tool) for real?")
    }

    static var explanation: String {
        String(localized: "It is a tool of a connected app; Mokun cannot tell what it changes.")
    }

    init(hint: AgentToolHint? = nil, argsSummary: String? = nil) {
        self.hint = hint
        self.argsSummary = argsSummary
    }

    private enum CodingKeys: String, CodingKey { case hint, argsSummary }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        hint = try? c.decodeIfPresent(AgentToolHint.self, forKey: .hint)
        argsSummary = (try? c.decodeIfPresent(String.self, forKey: .argsSummary))?.nilIfEmpty
    }
}

/// `describeAgentGrants` result: one localized sentence and the rules grouped by section.
struct AgentGrantsDescription: Decodable, Sendable {
    struct Item: Decodable, Hashable, Sendable {
        var rule: String
        /// `connections`, `files`, `web`, `commands` or `other`.
        var section: String
        var family: String
        var access: AgentToolAccess?
        var label: String
        var subject: String?
        /// The runtime's verdict: no run used this rule for a long time.
        var unused: Bool

        private enum CodingKeys: String, CodingKey { case rule, section, family, access, label, subject, unused }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            rule = try c.decode(String.self, forKey: .rule)
            section = (try? c.decodeIfPresent(String.self, forKey: .section)) ?? "other"
            family = (try? c.decodeIfPresent(String.self, forKey: .family)) ?? "other"
            access = try? c.decodeIfPresent(AgentToolAccess.self, forKey: .access)
            label = (try? c.decodeIfPresent(String.self, forKey: .label)) ?? rule
            subject = try? c.decodeIfPresent(String.self, forKey: .subject)
            unused = (try? c.decodeIfPresent(Bool.self, forKey: .unused)) ?? false
        }
    }

    var summary: String
    var items: [Item]
    var sections: AgentGrantSections
    /// Present when the grants were compared with a saved list.
    var diff: AgentGrantChanges?

    init(summary: String = "", items: [Item] = [], sections: AgentGrantSections = AgentGrantSections()) {
        self.summary = summary
        self.items = items
        self.sections = sections
    }

    private enum CodingKeys: String, CodingKey { case summary, items, sections, diff }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        summary = (try? c.decodeIfPresent(String.self, forKey: .summary)) ?? ""
        items = c.decodeLossy(Item.self, forKey: .items)
        sections = (try? c.decodeIfPresent(AgentGrantSections.self, forKey: .sections)) ?? AgentGrantSections()
        diff = try? c.decodeIfPresent(AgentGrantChanges.self, forKey: .diff)
    }
}

/// One part of a `draftAgent` result that was dropped (`code`: the client words it).
struct AgentDraftWarning: Decodable, Hashable, Sendable {
    var code: String
    var subject: String?
}

/// `draftAgent` result: the fields of a definition the model proposed, nothing saved.
/// `success: false` (no `draft`) means the client falls back to the plain pre-fill.
struct AgentDraftResult: Decodable, Sendable {
    var title: String
    /// Empty when the model's handle was not valid: the user types one.
    var name: String
    var description: String
    var prompt: String
    var triggers: [AgentTrigger]
    var tools: [String]
    var grants: [String]
    var notifyMode: String
    var warnings: [AgentDraftWarning]

    init(
        title: String, name: String = "", description: String = "", prompt: String, triggers: [AgentTrigger] = [],
        tools: [String] = [], grants: [String] = [], notifyMode: String = "always", warnings: [AgentDraftWarning] = []
    ) {
        self.title = title
        self.name = name
        self.description = description
        self.prompt = prompt
        self.triggers = triggers
        self.tools = tools
        self.grants = grants
        self.notifyMode = notifyMode
        self.warnings = warnings
    }

    private enum CodingKeys: String, CodingKey { case draft, warnings }
    private enum DraftKeys: String, CodingKey {
        case title, name, description, prompt, triggers, tools, grants, notifyMode
    }
    /// A template or draft only offers triggers the form can edit.
    private struct LossyTrigger: Decodable {
        let value: AgentTrigger?
        init(from decoder: Decoder) throws { value = (try? AgentTrigger(from: decoder)).flatMap { $0.isEditable ? $0 : nil } }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let d = try c.nestedContainer(keyedBy: DraftKeys.self, forKey: .draft)
        title = (try? d.decodeIfPresent(String.self, forKey: .title)) ?? ""
        name = (try? d.decodeIfPresent(String.self, forKey: .name)) ?? ""
        description = (try? d.decodeIfPresent(String.self, forKey: .description)) ?? ""
        prompt = (try? d.decodeIfPresent(String.self, forKey: .prompt)) ?? ""
        triggers = (try? d.decode([LossyTrigger].self, forKey: .triggers))?.compactMap(\.value) ?? []
        tools = (try? d.decodeIfPresent([String].self, forKey: .tools)) ?? []
        grants = (try? d.decodeIfPresent([String].self, forKey: .grants)) ?? []
        notifyMode = (try? d.decodeIfPresent(String.self, forKey: .notifyMode)) ?? "always"
        warnings = (try? c.decodeIfPresent([AgentDraftWarning].self, forKey: .warnings)) ?? []
    }
}

/// One call a dry run did not run (`AgentRunInfo.wouldDo`): a simulated built-in write, or an MCP call the person skipped.
struct AgentWouldDo: Decodable, Hashable, Sendable {
    var tool: String
    /// The call as a person reads it.
    var label: String
    /// `write` or `delete` for a built-in call; nil for an MCP call, whose effect nothing Mokun trusts classes.
    var access: AgentToolAccess?
    /// The grant rule that would cover it.
    var rule: String
    var argsSummary: String

    init(tool: String, label: String, access: AgentToolAccess? = nil, rule: String, argsSummary: String = "") {
        self.tool = tool
        self.label = label
        self.access = access
        self.rule = rule
        self.argsSummary = argsSummary
    }

    private enum CodingKeys: String, CodingKey { case tool, label, access, rule, argsSummary }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        tool = try c.decode(String.self, forKey: .tool)
        access = try? c.decodeIfPresent(AgentToolAccess.self, forKey: .access)
        rule = try c.decode(String.self, forKey: .rule)
        label = (try? c.decodeIfPresent(String.self, forKey: .label)) ?? tool
        argsSummary = (try? c.decodeIfPresent(String.self, forKey: .argsSummary)) ?? ""
    }
}

/// A broader read rule offered after repeated one-off allowed reads (`AgentSummary.grantSuggestions`).
struct AgentGrantSuggestion: Decodable, Hashable, Sendable {
    var rule: String
    /// `domains` or `folder`.
    var basis: String
    var count: Int
    var examples: [String]

    init(rule: String, basis: String, count: Int = 0, examples: [String] = []) {
        self.rule = rule
        self.basis = basis
        self.count = count
        self.examples = examples
    }

    private enum CodingKeys: String, CodingKey { case rule, basis, count, examples }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        rule = try c.decode(String.self, forKey: .rule)
        basis = (try? c.decodeIfPresent(String.self, forKey: .basis)) ?? "folder"
        count = (try? c.decodeIfPresent(Int.self, forKey: .count)) ?? 0
        examples = (try? c.decodeIfPresent([String].self, forKey: .examples)) ?? []
    }
}

/// Reads the runtime's one-line wording off a trigger entry without touching the trigger itself.
enum AgentTriggerSummary {
    private enum Key: String, CodingKey { case summary }

    static func read(_ decoder: Decoder) -> String {
        guard let container = try? decoder.container(keyedBy: Key.self) else { return "" }
        return (try? container.decodeIfPresent(String.self, forKey: .summary)) ?? ""
    }
}

/// `previewAgentTrigger` result: the runtime validates and words a trigger and lists its next runs.
struct AgentTriggerPreview: Decodable, Sendable {
    var valid: Bool
    var error: String?
    var summary: String
    /// ISO times of the next runs (a schedule only).
    var next: [String]

    init(valid: Bool, error: String? = nil, summary: String = "", next: [String] = []) {
        self.valid = valid
        self.error = error
        self.summary = summary
        self.next = next
    }

    private enum CodingKeys: String, CodingKey { case valid, error, summary, next }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        valid = (try? c.decodeIfPresent(Bool.self, forKey: .valid)) ?? false
        error = try? c.decodeIfPresent(String.self, forKey: .error)
        summary = (try? c.decodeIfPresent(String.self, forKey: .summary)) ?? ""
        next = (try? c.decodeIfPresent([String].self, forKey: .next)) ?? []
    }
}
