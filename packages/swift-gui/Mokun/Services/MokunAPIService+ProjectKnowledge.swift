import Foundation

extension MokunAPIService {
    struct ProjectKnowledgeStatus: Codable, Equatable {
        struct FileError: Codable, Hashable {
            var path: String
            var error: String
        }
        /// Index rows of one folder (or of the rows no current folder owns).
        struct FileStats: Codable, Equatable {
            var fileCount: Int
            var chunkCount: Int
            var lastIndexedAt: Double?
            var errorCount: Int
            var errors: [FileError]
        }
        struct Source: Codable, Equatable, Identifiable {
            var id: String { path }
            var path: String
            var label: String
            /// `document` (project documents), `read-only` (a folder), `code` (the repository).
            var kind: String
            var fileCount: Int
            var chunkCount: Int
            var lastIndexedAt: Double?
            var errorCount: Int
            var errors: [FileError]
        }
        var available: Bool
        var enabled: Bool
        var fileCount: Int
        var chunkCount: Int
        var lastIndexedAt: Double?
        var lastError: String?
        /// Per-folder breakdown (absent from older runtimes).
        var sources: [Source]?
        var other: FileStats?
        /// Index files on disk (database + journal); absent from older runtimes, as are the three below.
        var storageBytes: Int? = nil
        /// Chunks that have a vector for the active embedding model.
        var embeddedChunkCount: Int? = nil
        /// Chunks that get a vector at all (source code does not); older runtimes count every chunk.
        var embeddableChunkCount: Int? = nil
        var embeddingsEnabled: Bool? = nil
        /// Indexing is paused (the runtime keeps it across restarts).
        var paused: Bool? = nil
    }

    /// The index calls name their project by root (`workspaceRoot`); without one the runtime answers
    /// for the focused chat's project.
    func getProjectKnowledgeStatus(workspaceRoot: String? = nil) async throws -> ProjectKnowledgeStatus {
        guard let raw = try await performActionRaw(
            method: "getProjectKnowledgeStatus",
            params: Self.params([:], projectRoot: workspaceRoot)
        ) as? [String: Any] else {
            return ProjectKnowledgeStatus(
                available: false,
                enabled: false,
                fileCount: 0,
                chunkCount: 0,
                lastIndexedAt: nil,
                lastError: nil
            )
        }
        return try IpcJSON.decode(raw, decoder: decoder) as ProjectKnowledgeStatus
    }

    struct DocSyncStatus: Codable {
        struct Library: Codable, Hashable {
            var tech: String
            var version: String
            var pages: Int?
        }
        var enabled: Bool
        var state: String
        var detected: [Library]
        var synced: [Library]
        var errorMessage: String?

        var isBusy: Bool { state == "detecting" || state == "syncing" }
    }

    func getDocSyncStatus() async throws -> DocSyncStatus {
        let raw = try await performActionRaw(method: "getDocSyncStatus", params: [:])
        return try IpcJSON.decode(raw ?? [:], decoder: decoder) as DocSyncStatus
    }

    func syncDocSync() async throws -> Bool {
        try await performAction(method: "syncDocSync", params: [:])
    }
}
