import Foundation
import SwiftUI

/// Per-project MCP server enablement, persisted in UserDefaults. The phone
/// mirrors the Mac's configured servers (`listMcpServers`) and lets the user
/// toggle which ones are active for each project; the enabled set rides along
/// on `sendMessage` as `chatMcpServers`. Remote MCP is strictly opt-in — the
/// runtime never auto-enables a server for the companion.
@MainActor
final class McpSelectionStore: ObservableObject {
    @Published private var byProject: [String: Set<String>] = [:]

    private let defaultsKey = "mcpEnabledByProject"

    init() {
        if let raw = UserDefaults.standard.dictionary(forKey: defaultsKey) as? [String: [String]] {
            byProject = raw.mapValues(Set.init)
        }
    }

    func enabledServers(project: String) -> Set<String> {
        byProject[project] ?? []
    }

    func isEnabled(_ server: String, project: String) -> Bool {
        byProject[project]?.contains(server) ?? false
    }

    func setEnabled(_ enabled: Bool, server: String, project: String) {
        var set = byProject[project] ?? []
        if enabled { set.insert(server) } else { set.remove(server) }
        byProject[project] = set
        persist()
    }

    private func persist() {
        let encoded = byProject.mapValues(Array.init)
        UserDefaults.standard.set(encoded, forKey: defaultsKey)
    }
}
