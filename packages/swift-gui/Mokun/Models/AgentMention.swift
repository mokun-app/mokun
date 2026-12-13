import Foundation

// Pure logic of the composer's `@agent` mention and of "Make an agent from this
// chat": which text calls an agent, which agents the popup offers, and what the
// editor is pre-filled with. Nothing here touches the runtime.

/// One agent as the `@` popup offers it.
struct AgentMentionOption: Identifiable, Hashable, Sendable {
    let name: String
    let title: String

    var id: String { name }
    var handle: String { "@\(name)" }

    init(name: String, title: String) {
        self.name = name
        self.title = title
    }

    init(_ agent: AgentSummary) {
        self.init(name: agent.name, title: agent.title)
    }
}

enum AgentMention {
    /// A message that opens with `@handle`: the agent to start and the text after the handle.
    struct Call: Equatable {
        let name: String
        let extraText: String
    }

    /// The text after a leading `@` while the handle is still being typed
    /// (no whitespace yet); nil when the draft is not a mention in progress.
    static func query(in text: String) -> String? {
        guard text.hasPrefix("@") else { return nil }
        let body = text.dropFirst()
        guard !body.contains(where: \.isWhitespace) else { return nil }
        return String(body)
    }

    /// Agents matching the typed handle: handle prefix first, then title words,
    /// then anywhere in either. An empty query lists them all.
    static func suggestions(for query: String, from options: [AgentMentionOption], limit: Int = 8) -> [AgentMentionOption] {
        let needle = query.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
        guard !needle.isEmpty else { return Array(options.prefix(limit)) }
        func rank(_ option: AgentMentionOption) -> Int? {
            let name = option.name.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            let title = option.title.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            if name.hasPrefix(needle) { return 0 }
            if title.split(whereSeparator: \.isWhitespace).contains(where: { $0.hasPrefix(needle) }) { return 1 }
            if name.contains(needle) || title.contains(needle) { return 2 }
            return nil
        }
        return options
            .compactMap { option in rank(option).map { ($0, option) } }
            .sorted { $0.0 < $1.0 }
            .prefix(limit)
            .map(\.1)
    }

    /// The draft after the user picks an agent from the popup.
    static func completion(for option: AgentMentionOption) -> String {
        "\(option.handle) "
    }

    /// `@handle rest` for a known agent; nil for any other text, so it goes to the chat as written.
    static func parse(_ text: String, known: [AgentMentionOption]) -> Call? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.hasPrefix("@") else { return nil }
        let body = trimmed.dropFirst()
        let handle = String(body.prefix(while: { !$0.isWhitespace }))
        guard !handle.isEmpty,
              let match = known.first(where: { $0.name.caseInsensitiveCompare(handle) == .orderedSame })
        else { return nil }
        let rest = String(body.dropFirst(handle.count)).trimmingCharacters(in: .whitespacesAndNewlines)
        return Call(name: match.name, extraText: rest)
    }
}

/// The display-only row the runtime saves into the chat an agent was started from
/// (`agent_started` notice): the sentence in the UI language and the run chat to open.
struct AgentStartedNotice: Equatable {
    static let kind = "agent_started"

    let text: String
    let sessionId: String

    /// nil for any other row, or a notice without a run chat to open.
    static func make(_ message: StoreMessage) -> AgentStartedNotice? {
        guard message.noticeKind == kind,
              let sessionId = message.noticeArgs?["sessionId"]?.stringValue,
              !sessionId.isEmpty
        else { return nil }
        return AgentStartedNotice(text: message.text, sessionId: sessionId)
    }
}

/// What the composer shows while the call that starts an agent from `@` is running.
struct AgentStarting: Equatable {
    let name: String
    let title: String
}

// MARK: - From a chat

/// What "Make an automation from this chat" pre-fills.
struct AgentDraftSeed: Equatable {
    var title: String
    var instruction: String
    /// Tool names the chat used, in first-use order: offered as grants.
    var tools: [String]
    /// The project the automation starts in ("New automation" from a project's menu); nil: the page decides.
    var homeProjectId: String? = nil
}

enum AgentFromChat {
    /// The runtime's seed (the true first user message and the tools the chat called) becomes the
    /// instruction and the grants; the chat's title becomes the agent's. Nil for a chat without a
    /// user message.
    static func seed(_ seed: ChatAgentSeed, chatTitle: String?) -> AgentDraftSeed? {
        let instruction = seed.firstUserMessage?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !instruction.isEmpty else { return nil }
        let title = chatTitle?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return AgentDraftSeed(title: title, instruction: instruction, tools: AgentGrantRules.toolNames(seed.toolNames))
    }
}

/// Where the Agents page should go when it appears: set by the chat (trigger
/// bubble link, "Make an automation from this chat"), consumed once by the page.
enum AgentsPageIntent: Equatable {
    case edit(name: String)
    case new(AgentDraftSeed)
}
