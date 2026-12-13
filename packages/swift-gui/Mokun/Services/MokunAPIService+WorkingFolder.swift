import Foundation

// The chat's working folder as the explorer's second root (runtime
// `workingFolderStatus`): what the chat may do there and which files this
// conversation changed in it. The runtime derives both from the chat's
// checkpoint runs, so a client only renders them.

/// One file this conversation changed in the working folder.
struct WorkingFolderChange: Equatable, Sendable {
    enum Kind: String, Sendable {
        case created
        case modified
        case deleted
    }

    /// Folder-relative POSIX path.
    let path: String
    let kind: Kind
    let runId: String
    /// What `revertCheckpointFile` takes (absolute, unlike `path`).
    let undoPath: String
}

struct WorkingFolderStatus: Equatable, Sendable {
    enum Access: String, Sendable {
        case read
        case write
    }

    /// Whose folder it is, as the runtime states it: the chat's own choice or its project's.
    enum Origin: String, Sendable {
        case chat
        case project
    }

    var root: String?
    /// Nil while the runtime names none (an older runtime, or no folder).
    var origin: Origin?
    /// Nil until the runtime answered: nothing may be changed on a guess.
    var access: Access?
    var changes: [WorkingFolderChange] = []
    var truncated = false

    var isWritable: Bool { access == .write }

    /// Changes that are still on disk, one per path (a deletion has no row to mark).
    var presentChanges: [WorkingFolderChange] { changes.filter { $0.kind != .deleted } }

    static func parse(_ result: [String: Any]) -> WorkingFolderStatus {
        let changes = (result["changes"] as? [[String: Any]] ?? []).compactMap { raw -> WorkingFolderChange? in
            guard let path = raw["path"] as? String,
                  let kind = (raw["change"] as? String).flatMap(WorkingFolderChange.Kind.init(rawValue:)),
                  let runId = raw["runId"] as? String,
                  let undoPath = raw["undoPath"] as? String else { return nil }
            return WorkingFolderChange(path: path, kind: kind, runId: runId, undoPath: undoPath)
        }
        return WorkingFolderStatus(
            root: result["root"] as? String,
            origin: (result["origin"] as? String).flatMap(Origin.init(rawValue:)),
            access: (result["access"] as? String).flatMap(Access.init(rawValue:)),
            changes: changes,
            truncated: result["truncated"] as? Bool ?? false
        )
    }
}

/// The status port. Injected so the model is testable without IPC.
@MainActor
protocol WorkingFolderStatusReading: AnyObject {
    func workingFolderStatus() async throws -> WorkingFolderStatus
}

extension MokunAPIService: WorkingFolderStatusReading {
    func workingFolderStatus() async throws -> WorkingFolderStatus {
        guard let result = try await performActionRaw(method: "workingFolderStatus", params: [:]) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "The working folder could not be read."))
        }
        return WorkingFolderStatus.parse(result)
    }
}
