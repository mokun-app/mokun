import Foundation

/// The composer's `#file` popup port. Injected so the popup is testable without IPC.
@MainActor
protocol ComposerFileSource: AnyObject {
    func composerFiles(matching query: String) async throws -> [FileSuggestion]
}

extension MokunAPIService: ComposerFileSource {
    /// Typed text is matched and ranked by the runtime (`searchWorkspaceFiles`), which answers an
    /// empty query with no rows: a freshly opened popup lists the folder's top level instead.
    func composerFiles(matching query: String) async throws -> [FileSuggestion] {
        guard query.isEmpty else {
            return try await searchWorkspaceFiles(query: query, limit: FileAutocompletePopup.maxVisible, root: chatFileRoot)
                .map { FileSuggestion(id: $0.path, path: $0.path, isDirectory: false) }
        }
        let result = try await performActionRaw(method: "listWorkspaceFiles", params: ["depth": 1, "root": chatFileRoot.rawValue])
        return Self.composerTopLevelFiles(from: result as? [String: Any] ?? [:])
    }

    nonisolated static func composerTopLevelFiles(from result: [String: Any]) -> [FileSuggestion] {
        (result["entries"] as? [[String: Any]] ?? []).compactMap { entry in
            guard let path = entry["path"] as? String else { return nil }
            return FileSuggestion(id: path, path: path, isDirectory: entry["isDirectory"] as? Bool ?? false)
        }
    }
}
