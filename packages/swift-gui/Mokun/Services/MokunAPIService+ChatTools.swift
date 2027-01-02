import Foundation

/// One chat builtin of Settings › Active tools (runtime `chat-tool-settings-catalog.ts`).
struct ActiveTool: Decodable, Equatable, Sendable, Identifiable {
    let name: String
    /// Approximate tokens its schema costs in every chat request.
    let tokens: Int
    /// A default chat keeps this tool off the tool block until the user switches it on.
    let defaultDeferred: Bool
    /// On the tool block for the saved switches.
    let active: Bool

    var id: String { name }

    init(name: String, tokens: Int, defaultDeferred: Bool = false, active: Bool? = nil) {
        self.name = name
        self.tokens = tokens
        self.defaultDeferred = defaultDeferred
        self.active = active ?? !defaultDeferred
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        tokens = try c.decode(Int.self, forKey: .tokens)
        defaultDeferred = (try? c.decodeIfPresent(Bool.self, forKey: .defaultDeferred)) ?? false
        active = try c.decode(Bool.self, forKey: .active)
    }

    private enum CodingKeys: String, CodingKey { case name, tokens, defaultDeferred, active }
}

/// A catalog group or an onboarding choice: tools switched together. `id` is the
/// runtime's id, `label` its English fallback.
struct ActiveToolGroup: Decodable, Equatable, Sendable, Identifiable {
    let id: String
    let label: String
    let tools: [ActiveTool]
}

/// `listChatToolCatalog`: every switchable tool by group, and the few large,
/// rarely needed ones the onboarding offers (runtime-chosen).
struct ActiveToolCatalog: Decodable, Equatable, Sendable {
    let groups: [ActiveToolGroup]
    let onboarding: [ActiveToolGroup]
    /// Schema tokens of the active tools and of all of them; absent from an older runtime.
    let tokensOn: Int?
    let tokensAll: Int?

    init(groups: [ActiveToolGroup], onboarding: [ActiveToolGroup] = [], tokensOn: Int? = nil, tokensAll: Int? = nil) {
        self.groups = groups
        self.onboarding = onboarding
        self.tokensOn = tokensOn
        self.tokensAll = tokensAll
    }

    /// The runtime's reading of one listed tool, nil for a name it does not list.
    func isActive(_ name: String) -> Bool? {
        groups.flatMap(\.tools).first { $0.name == name }?.active
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        groups = try c.decode([ActiveToolGroup].self, forKey: .groups)
        onboarding = (try? c.decodeIfPresent([ActiveToolGroup].self, forKey: .onboarding)) ?? []
        tokensOn = try c.decodeIfPresent(Int.self, forKey: .tokensOn)
        tokensAll = try c.decodeIfPresent(Int.self, forKey: .tokensAll)
    }

    private enum CodingKeys: String, CodingKey { case groups, onboarding, tokensOn, tokensAll }
}

/// The settings port. Injected so the model is testable without IPC.
@MainActor
protocol ActiveToolCatalogReading: AnyObject {
    func chatToolCatalog() async throws -> ActiveToolCatalog
}

extension MokunAPIService {
    /// Ends one running sub-agent of the shown chat; the answer that started it goes on.
    func stopSubAgent(_ agentId: String) async throws -> Bool {
        guard let chat = currentState?.sessionId else { return false }
        return try await performAction(method: "stopSubAgent", params: ["id": chat, "agentId": agentId])
    }
}

extension MokunAPIService: ActiveToolCatalogReading {
    func chatToolCatalog() async throws -> ActiveToolCatalog {
        let raw = try await performActionRaw(method: "listChatToolCatalog", params: [:])
        return try IpcJSON.decode(raw ?? [:], decoder: decoder) as ActiveToolCatalog
    }
}
