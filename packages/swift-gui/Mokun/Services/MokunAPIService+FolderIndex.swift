import Foundation

/// What indexing a folder would cost (runtime `getFolderIndexPlan`): a read-only
/// walk with the same admission rule as the real index. Numbers are estimates;
/// every field decodes with a default so a runtime that omits one still yields a plan.
struct FolderIndexPlan: Decodable, Equatable, Sendable {
    let path: String
    /// Files that would be indexed (after the cap).
    let files: Int
    let sizeBytes: Int
    /// More admissible files than `maxFiles`.
    let truncated: Bool
    let maxFiles: Int
    /// Online-only placeholders: skipped, never downloaded.
    let cloudOnlyFiles: Int
    let cloudOnlyBytes: Int
    /// The path lies in a cloud-sync location.
    let cloudFolder: Bool
    /// Rough first-index wall time; nil = the runtime cannot estimate.
    let estimatedSeconds: Double?
    let estimatedIndexBytes: Int
    /// Rows under this path already in the index.
    let alreadyIndexedFiles: Int

    init(
        path: String,
        files: Int = 0,
        sizeBytes: Int = 0,
        truncated: Bool = false,
        maxFiles: Int = 0,
        cloudOnlyFiles: Int = 0,
        cloudOnlyBytes: Int = 0,
        cloudFolder: Bool = false,
        estimatedSeconds: Double? = nil,
        estimatedIndexBytes: Int = 0,
        alreadyIndexedFiles: Int = 0
    ) {
        self.path = path
        self.files = files
        self.sizeBytes = sizeBytes
        self.truncated = truncated
        self.maxFiles = maxFiles
        self.cloudOnlyFiles = cloudOnlyFiles
        self.cloudOnlyBytes = cloudOnlyBytes
        self.cloudFolder = cloudFolder
        self.estimatedSeconds = estimatedSeconds
        self.estimatedIndexBytes = estimatedIndexBytes
        self.alreadyIndexedFiles = alreadyIndexedFiles
    }

    private enum CodingKeys: String, CodingKey {
        case path, files, sizeBytes, truncated, maxFiles, cloudOnlyFiles, cloudOnlyBytes
        case cloudFolder, estimatedSeconds, estimatedIndexBytes, alreadyIndexedFiles
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        path = try c.decodeIfPresent(String.self, forKey: .path) ?? ""
        files = try c.decodeIfPresent(Int.self, forKey: .files) ?? 0
        sizeBytes = try c.decodeIfPresent(Int.self, forKey: .sizeBytes) ?? 0
        truncated = try c.decodeIfPresent(Bool.self, forKey: .truncated) ?? false
        maxFiles = try c.decodeIfPresent(Int.self, forKey: .maxFiles) ?? 0
        cloudOnlyFiles = try c.decodeIfPresent(Int.self, forKey: .cloudOnlyFiles) ?? 0
        cloudOnlyBytes = try c.decodeIfPresent(Int.self, forKey: .cloudOnlyBytes) ?? 0
        cloudFolder = try c.decodeIfPresent(Bool.self, forKey: .cloudFolder) ?? false
        estimatedSeconds = try c.decodeIfPresent(Double.self, forKey: .estimatedSeconds)
        estimatedIndexBytes = try c.decodeIfPresent(Int.self, forKey: .estimatedIndexBytes) ?? 0
        alreadyIndexedFiles = try c.decodeIfPresent(Int.self, forKey: .alreadyIndexedFiles) ?? 0
    }
}

/// `clearProjectKnowledgeIndex` result: the new on-disk size and whether
/// indexing stayed paused (a delete without rebuild leaves it paused).
struct ClearProjectKnowledgeIndexResult: Equatable, Sendable {
    let success: Bool
    let storageBytes: Int
    let paused: Bool
}

/// The pre-add plan port. Injected so the confirmation model is testable without IPC.
@MainActor
protocol FolderIndexPlanning: AnyObject {
    /// nil = no plan (the runtime reported an error, or an older runtime lacks the call).
    func folderIndexPlan(path: String) async -> FolderIndexPlan?
}

extension MokunAPIService: FolderIndexPlanning {
    func folderIndexPlan(path: String) async -> FolderIndexPlan? {
        guard let raw = try? await performActionRaw(method: "getFolderIndexPlan", params: ["path": path]) as? [String: Any],
              raw["error"] == nil
        else { return nil }
        return try? IpcJSON.decode(raw, decoder: decoder)
    }

    /// Delete every index row, then compact the file. `rebuild` resumes indexing and
    /// starts a full pass; without it indexing stays paused until the user resumes.
    func clearProjectKnowledgeIndex(rebuild: Bool) async throws -> ClearProjectKnowledgeIndexResult {
        guard let raw = try await performActionRaw(
            method: "clearProjectKnowledgeIndex",
            params: ["rebuild": rebuild]
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        if let message = raw["error"] as? String { throw APIError.serverError(message) }
        return ClearProjectKnowledgeIndexResult(
            success: raw["success"] as? Bool ?? false,
            storageBytes: (raw["storageBytes"] as? NSNumber)?.intValue ?? 0,
            paused: raw["paused"] as? Bool ?? !rebuild
        )
    }
}
