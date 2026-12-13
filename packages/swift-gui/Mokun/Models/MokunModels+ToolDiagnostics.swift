// Models/MokunModels+ToolDiagnostics.swift
// Active-skill, tool diagnostics and chat tool catalog models, split out of MokunModels+AgentState.swift.

import Foundation

/// Skills active for the current turn (matched, slash-activated, or load_skill).
struct ActiveSkillSnapshot: Codable, Equatable, Identifiable {
    let id: String
    let name: String
}

struct ToolDiagnostics: Codable {
    let profile: String
    let visibleToolNames: [String]
    let alwaysOnToolNames: [String]
    let mcpToolNames: [String]
    let mcpServers: [McpToolServer]
    let mcpConfiguredServerNames: [String]
    let mcpConnectedServerNames: [String]
    let mcpMissingServerNames: [String]
    let codeGraphVisible: Bool
    let codeGraphStatus: String?
    let mcpStatus: String?
    let shellVisible: Bool
    let gitVisible: Bool
    let artifactToolsVisible: Bool
    let rerankedToolCount: Int
    let totalToolCount: Int
    let lazyMcpEnabled: Bool?
    let taskEnabledMcpServerNames: [String]?
    let mcpServerCatalog: [McpServerCatalogEntry]?
    let lastToolRerankReason: String?
    /// Chat profile only: read-only catalog of the capability groups the fixed
    /// chat surface offers. Absent on older runtimes and in code mode.
    var chatToolCatalog: [ChatToolCatalogGroup]? = nil
}

/// One capability group of the fixed chat tool surface (runtime
/// `ChatToolCatalogGroup`). Display-only — there is nothing to toggle.
struct ChatToolCatalogGroup: Codable, Equatable, Identifiable {
    let id: String
    let label: String
    let summary: String
    let toolNames: [String]

    init(id: String, label: String, summary: String, toolNames: [String]) {
        self.id = id
        self.label = label
        self.summary = summary
        self.toolNames = toolNames
    }

    /// Tolerant: a missing summary/tool list must not fail the whole state decode.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        label = (try c.decodeIfPresent(String.self, forKey: .label)) ?? id
        summary = (try c.decodeIfPresent(String.self, forKey: .summary)) ?? ""
        toolNames = (try c.decodeIfPresent([String].self, forKey: .toolNames)) ?? []
    }
}

struct McpServerCatalogEntry: Codable, Identifiable {
    let serverId: String
    let toolCount: Int
    let loaded: Bool
    let sampleToolNames: [String]
    var id: String { serverId }
}

struct McpToolServer: Codable, Identifiable {
    let name: String
    let toolCount: Int
    var id: String { name }
}
