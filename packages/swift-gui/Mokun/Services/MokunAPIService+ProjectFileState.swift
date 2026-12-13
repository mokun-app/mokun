import Foundation

// Two states of a project's files the runtime owns: "In context" (`setChatProjectFileInContext`, the
// `inContext` flag of the listings) and "Recently deleted" (`listDeletedProjectFiles`,
// `restoreDeletedProjectFile`, `purgeDeletedProjectFile`, the `deletedId` of `removeChatLibraryEntry`).
// The retention of deleted files is the runtime's: the client shows `expiresAt`, it holds no constant.

/// One entry of a project's recently-deleted store.
struct DeletedProjectFile: Hashable, Sendable, Identifiable {
    let id: String
    /// `library/<name>`: where it sat.
    let ref: String
    let name: String
    let deletedAt: Date
    let expiresAt: Date
    let origin: LibraryOrigin?
    /// The chat that kept it.
    let keptBy: String?

    init?(wire: [String: Any]) {
        guard let id = (wire["id"] as? String)?.nilIfEmpty, let ref = (wire["ref"] as? String)?.nilIfEmpty else { return nil }
        self.init(
            id: id,
            ref: ref,
            name: (wire["name"] as? String)?.nilIfEmpty ?? (ref as NSString).lastPathComponent,
            deletedAt: Self.date(wire["deletedAt"]) ?? .distantPast,
            expiresAt: Self.date(wire["expiresAt"]) ?? .distantFuture,
            origin: LibraryOrigin(wire: wire["origin"]),
            keptBy: (wire["keptBy"] as? String)?.nilIfEmpty
        )
    }

    init(id: String, ref: String, name: String, deletedAt: Date, expiresAt: Date, origin: LibraryOrigin? = nil, keptBy: String? = nil) {
        self.id = id
        self.ref = ref
        self.name = name
        self.deletedAt = deletedAt
        self.expiresAt = expiresAt
        self.origin = origin
        self.keptBy = keptBy
    }

    /// The runtime writes ISO times, with or without fractional seconds.
    private static func date(_ raw: Any?) -> Date? {
        guard let text = raw as? String else { return nil }
        let plain = ISO8601DateFormatter()
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return fractional.date(from: text) ?? plain.date(from: text)
    }
}

/// `restoreDeletedProjectFile` result: `renamed` says the old name was taken meanwhile.
struct DeletedFileRestore: Equatable, Sendable {
    let path: String
    let absolutePath: String
    let renamed: Bool
    let redirected: Bool

    var name: String { (path as NSString).lastPathComponent }
}

/// What deleting a kept file answers: the id its entry has in the recently-deleted store.
struct ChatFileDeletion: Equatable, Sendable {
    let deletedId: String?
}

/// The runtime port of the two states. Ports that cannot (offscreen renders, older test doubles) keep the defaults.
@MainActor
protocol ProjectFileStateProviding: AnyObject {
    func setChatProjectFileInContext(projectId: String, ref: String, inContext: Bool) async throws
    /// Takes an older `documents/` copy (or a project file given by its ref) out of context.
    func takeChatProjectDocumentOutOfContext(projectId: String, storedPath: String) async throws
    func listDeletedProjectFiles(projectId: String) async throws -> [DeletedProjectFile]
    func restoreDeletedProjectFile(projectId: String, id: String) async throws -> DeletedFileRestore
    func purgeDeletedProjectFile(projectId: String, id: String) async throws
}

extension ProjectFileStateProviding {
    func setChatProjectFileInContext(projectId: String, ref: String, inContext: Bool) async throws {
        throw APIError.serverError(String(localized: "Files cannot be changed here."))
    }

    func takeChatProjectDocumentOutOfContext(projectId: String, storedPath: String) async throws {
        throw APIError.serverError(String(localized: "Files cannot be changed here."))
    }

    func listDeletedProjectFiles(projectId: String) async throws -> [DeletedProjectFile] { [] }

    func restoreDeletedProjectFile(projectId: String, id: String) async throws -> DeletedFileRestore {
        throw APIError.serverError(String(localized: "Files cannot be restored here."))
    }

    func purgeDeletedProjectFile(projectId: String, id: String) async throws {
        throw APIError.serverError(String(localized: "Files cannot be changed here."))
    }
}

extension MokunAPIService: ProjectFileStateProviding {
    func setChatProjectFileInContext(projectId: String, ref: String, inContext: Bool) async throws {
        let raw = try await performActionRaw(
            method: "setChatProjectFileInContext",
            params: ["id": projectId, "ref": ref, "inContext": inContext]
        )
        try Self.requireSuccess(raw, fallback: String(localized: "Could not change the file’s context"))
    }

    func takeChatProjectDocumentOutOfContext(projectId: String, storedPath: String) async throws {
        try await removeChatProjectDocument(id: projectId, storedPath: storedPath)
    }

    func deleteChatLibraryEntry(sessionId: String, path: String) async throws -> ChatFileDeletion {
        let raw = try await performActionRaw(
            method: "removeChatLibraryEntry",
            params: ["sessionId": sessionId, "path": path]
        )
        try Self.requireSuccess(raw, fallback: String(localized: "Could not delete the file"))
        return ChatFileDeletion(deletedId: ((raw as? [String: Any])?["deletedId"] as? String)?.nilIfEmpty)
    }

    func listDeletedProjectFiles(projectId: String) async throws -> [DeletedProjectFile] {
        let raw = try await performActionRaw(method: "listDeletedProjectFiles", params: ["projectId": projectId])
        try Self.requireSuccess(raw, fallback: String(localized: "Could not list the deleted files"))
        let rows = (raw as? [String: Any])?["entries"] as? [[String: Any]] ?? []
        return rows.compactMap(DeletedProjectFile.init(wire:))
    }

    func restoreDeletedProjectFile(projectId: String, id: String) async throws -> DeletedFileRestore {
        let raw = try await performActionRaw(method: "restoreDeletedProjectFile", params: ["projectId": projectId, "id": id])
        try Self.requireSuccess(raw, fallback: String(localized: "Could not restore the file"))
        let result = raw as? [String: Any] ?? [:]
        guard let path = result["path"] as? String, let absolutePath = result["absolutePath"] as? String else {
            throw APIError.decodingError
        }
        return DeletedFileRestore(
            path: path, absolutePath: absolutePath,
            renamed: result["renamed"] as? Bool ?? false, redirected: result["redirected"] as? Bool ?? false
        )
    }

    func purgeDeletedProjectFile(projectId: String, id: String) async throws {
        let raw = try await performActionRaw(method: "purgeDeletedProjectFile", params: ["projectId": projectId, "id": id])
        try Self.requireSuccess(raw, fallback: String(localized: "Could not delete the file for good"))
    }

    /// The runtime's refusal text, or `fallback` when it gave none.
    private static func requireSuccess(_ raw: Any?, fallback: String) throws {
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? fallback)
        }
    }
}
