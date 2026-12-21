import Foundation

/// One chat builtin of Settings › Active tools (runtime `chat-tool-settings-catalog.ts`).
struct ActiveTool: Decodable, Equatable, Sendable, Identifiable {
    let name: String
    /// Approximate tokens its schema costs in every chat request.
    let tokens: Int
    /// A default chat keeps this tool off the tool block until the user switches it on.
    let defaultDeferred: Bool

    var id: String { name }

    init(name: String, tokens: Int, defaultDeferred: Bool = false) {
        self.name = name
        self.tokens = tokens
        self.defaultDeferred = defaultDeferred
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        tokens = try c.decode(Int.self, forKey: .tokens)
        defaultDeferred = (try? c.decodeIfPresent(Bool.self, forKey: .defaultDeferred)) ?? false
    }

    private enum CodingKeys: String, CodingKey { case name, tokens, defaultDeferred }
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

    init(groups: [ActiveToolGroup], onboarding: [ActiveToolGroup] = []) {
        self.groups = groups
        self.onboarding = onboarding
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        groups = try c.decode([ActiveToolGroup].self, forKey: .groups)
        onboarding = (try? c.decodeIfPresent([ActiveToolGroup].self, forKey: .onboarding)) ?? []
    }

    private enum CodingKeys: String, CodingKey { case groups, onboarding }
}

/// The settings port. Injected so the model is testable without IPC.
@MainActor
protocol ActiveToolCatalogReading: AnyObject {
    func chatToolCatalog() async throws -> ActiveToolCatalog
}

extension MokunAPIService: ActiveToolCatalogReading {
    func chatToolCatalog() async throws -> ActiveToolCatalog {
        let raw = try await performActionRaw(method: "listChatToolCatalog", params: [:])
        return try IpcJSON.decode(raw ?? [:], decoder: decoder) as ActiveToolCatalog
    }
}
