import Foundation

extension MokunAPIService {
    struct MemoryRecord: Codable, Identifiable {
        let id: String
        let workspaceHash: String
        let category: String
        let topic: String
        let content: String
        let confidence: Double
        let source: String
        let createdAt: TimeInterval
        let lastValidatedAt: TimeInterval
        let tags: [String]
        /// The runtime found the text repeats something Mokun read (a web page, a document), not something it was told.
        var fromOutsideContent: Bool? = nil
    }

    /// One read of the memory list: what is searched for and how many rows it may return.
    struct MemoryListQuery: Hashable, Sendable {
        /// Rows the first read returns and "Show more" adds; Tauri reads the same page. @provenance contract
        static let pageSize = 200
        var search = ""
        var limit = pageSize
    }

    struct MemoryObservability: Codable {
        let writes: Int
        let superseded: Int
        let duplicatesFlagged: Int
        let contradictionsFlagged: Int
        let staleDemoted: Int
        let compactedMerges: Int
        let retrievals: Int
        let zeroResultRetrievals: Int
    }

    struct MemoryStats: Codable {
        let total: Int
        let byCategory: [String: Int]?
        let observability: MemoryObservability?
    }

    /// The memory calls name their project by root (`workspaceRoot`); without one the runtime answers for the
    /// focused chat's project.
    func listMemories(workspaceRoot: String? = nil, query: MemoryListQuery = MemoryListQuery()) async throws -> [MemoryRecord] {
        var params: [String: Any] = ["maxResults": query.limit]
        if !query.search.isEmpty { params["search"] = query.search }
        guard let raw = try await performActionRaw(method: "listMemories", params: Self.params(params, projectRoot: workspaceRoot)) as? [String: Any],
              let memoriesRaw = raw["memories"] as? [[String: Any]] else { return [] }
        // Per-record decode, not all-or-nothing: one malformed row used to
        // blank the ENTIRE list (try? decode ?? []) while the category chips
        // — plain COUNTs — kept rendering. A bare number in another row's
        // tags once hid 119 memories in one workspace. Skip poison rows and
        // surface the loss in the log instead of failing silently.
        let records: [MemoryRecord] = memoriesRaw.compactMap { row in
            do {
                return try IpcJSON.decode(row, decoder: decoder) as MemoryRecord
            } catch {
                NSLog("[MokunAPIService] Skipping malformed memory record: \(error)")
                return nil
            }
        }
        return records
    }

    func deleteMemory(id: String, hard: Bool = false, workspaceRoot: String? = nil) async throws -> Bool {
        return try await performAction(
            method: "deleteMemory", params: Self.params(["id": id, "hard": hard], projectRoot: workspaceRoot)
        )
    }

    /// Edit an existing memory's topic, content, and/or tags. Returns the updated record.
    func updateMemory(
        id: String,
        topic: String? = nil,
        content: String? = nil,
        tags: [String]? = nil,
        workspaceRoot: String? = nil
    ) async throws -> MemoryRecord? {
        var params: [String: Any] = ["id": id]
        if let topic { params["topic"] = topic }
        if let content { params["content"] = content }
        if let tags { params["tags"] = tags }
        guard let raw = try await performActionRaw(
            method: "updateMemory", params: Self.params(params, projectRoot: workspaceRoot)
        ) as? [String: Any] else {
            return nil
        }
        if (raw["success"] as? Bool) != true {
            let message = (raw["error"] as? String) ?? String(localized: "Update failed")
            throw NSError(domain: "Mokun.Memory", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
        }
        guard let mem = raw["memory"] as? [String: Any] else { return nil }
        return try? IpcJSON.decode(mem, decoder: decoder) as MemoryRecord
    }

    /// Store a memory the user wrote by hand. Returns the new record.
    func createMemory(
        category: String,
        topic: String,
        content: String,
        tags: [String],
        workspaceRoot: String? = nil
    ) async throws -> MemoryRecord? {
        let params: [String: Any] = ["category": category, "topic": topic, "content": content, "tags": tags]
        guard let raw = try await performActionRaw(
            method: "createMemory", params: Self.params(params, projectRoot: workspaceRoot)
        ) as? [String: Any] else {
            return nil
        }
        if (raw["success"] as? Bool) != true {
            let message = (raw["error"] as? String) ?? String(localized: "Save failed")
            throw NSError(domain: "Mokun.Memory", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
        }
        guard let mem = raw["memory"] as? [String: Any] else { return nil }
        return try? IpcJSON.decode(mem, decoder: decoder) as MemoryRecord
    }

    /// The project's memories as one Markdown document, and the title the runtime gave it (the project's name).
    func exportMemories(workspaceRoot: String? = nil) async throws -> (title: String, markdown: String) {
        let raw = try await performActionRaw(
            method: "exportMemories", params: Self.params([:], projectRoot: workspaceRoot)
        ) as? [String: Any]
        guard (raw?["success"] as? Bool) == true, let markdown = raw?["markdown"] as? String else {
            let message = (raw?["error"] as? String) ?? String(localized: "Export failed")
            throw NSError(domain: "Mokun.Memory", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
        }
        return ((raw?["title"] as? String) ?? String(localized: "Memory"), markdown)
    }

    /// Clear all memories for a workspace (soft by default). Returns how many were cleared.
    @discardableResult
    func clearMemories(workspaceRoot: String? = nil, hard: Bool = false) async throws -> Int {
        guard let raw = try await performActionRaw(
            method: "clearMemories", params: Self.params(["hard": hard], projectRoot: workspaceRoot)
        ) as? [String: Any] else {
            return 0
        }
        return raw["count"] as? Int ?? 0
    }

    func getMemoryStats(workspaceRoot: String? = nil) async throws -> MemoryStats? {
        guard let raw = try await performActionRaw(
            method: "getMemoryStats", params: Self.params([:], projectRoot: workspaceRoot)
        ) as? [String: Any] else { return nil }
        return try? IpcJSON.decode(raw, decoder: decoder) as MemoryStats
    }
}
