import Foundation

/// One chat builtin of Settings › Active tools (runtime `chat-tool-settings-catalog.ts`).
struct ActiveTool: Decodable, Equatable, Sendable, Identifiable {
    let name: String
    /// Approximate tokens its schema costs in every chat request.
    let tokens: Int

    var id: String { name }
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
