import Foundation
import SwiftUI

// Chat file listing + the project's kept files (runtime `listChatFiles`,
// `promoteChatArtifact` = Keep, `removeChatLibraryEntry`, `mergeChatLibraryCopies`). The runtime owns the
// layout (`chats/<sessionId>/{artifacts,skill_output,uploads}` and the
// project `library/`) and walks the disk; the Mac client only renders it.

/// Where a library file came from, as the runtime states it (`origin` on listing entries): a chat that kept it,
/// a design handed to the project, an automation's delivered answer, or the person adding it. Absent when
/// nothing records it; clients then say nothing rather than guess.
enum LibraryOrigin: Hashable, Sendable {
    case chat(sessionId: String)
    case design(designProjectId: String, designName: String, folderName: String?)
    case automation(name: String)
    case user

    init?(wire: Any?) {
        guard let record = wire as? [String: Any] else { return nil }
        let text = { (key: String) in (record[key] as? String)?.nilIfEmpty }
        switch record["kind"] as? String {
        case "chat":
            guard let sessionId = text("sessionId") else { return nil }
            self = .chat(sessionId: sessionId)
        case "design":
            guard let id = text("designProjectId"), let name = text("designName") else { return nil }
            self = .design(designProjectId: id, designName: name, folderName: text("folderName"))
        case "automation":
            guard let name = text("name") else { return nil }
            self = .automation(name: name)
        case "user":
            self = .user
        default:
            return nil
        }
    }
}

/// One file of a chat session or of the project library.
struct ChatFileEntry: Hashable, Sendable {
    enum Area: String, Sendable {
        case session
        case library
        /// An older copy under the project's `documents/`: no chat-file ref, open it by `absolutePath`.
        case document
    }

    /// Runtime ref: `artifacts/…`, `skill_output/…`, `uploads/…` or `library/…`.
    let path: String
    let area: Area
    let absolutePath: String
    let size: Int
    /// Milliseconds since the epoch.
    let modifiedAt: Double
    /// Library entries: kept in the project by a chat. Session entries: a copy of an older keep still sits beside the chat's unit.
    let promoted: Bool
    /// Library entries: the chat that kept it.
    let sourceSessionId: String?
    /// The keeping chat's listing only: the `artifacts/…` ref the file had before it moved, which earlier messages still name.
    let keptFrom: String?
    /// Library entries: where the file came from; nil when nothing records it.
    let origin: LibraryOrigin?
    /// The runtime can open this page in the Design tab (`openInDesign`).
    let canOpenInDesign: Bool
    /// Where the file was copied from and at which version; nil when it is no copy.
    let lineage: ArtifactLineage?
    /// Whether the copy's source changed or vanished, or its copies changed (`lineageFacts`); nil when nothing differs.
    let lineageFacts: ArtifactLineageFacts?
    /// Every chat of the project knows this file (`setChatProjectFileInContext`); the runtime's fact.
    let inContext: Bool

    /// Lives in the project (`library/…`): the one place a kept file exists.
    var isKept: Bool { area == .library }
    /// Still in the chat that made it.
    var isFromChat: Bool { area == .session }

    init(
        path: String,
        area: Area,
        absolutePath: String,
        size: Int,
        modifiedAt: Double,
        promoted: Bool = false,
        sourceSessionId: String? = nil,
        keptFrom: String? = nil,
        origin: LibraryOrigin? = nil,
        canOpenInDesign: Bool = false,
        lineage: ArtifactLineage? = nil,
        lineageFacts: ArtifactLineageFacts? = nil,
        inContext: Bool = false
    ) {
        self.path = path
        self.area = area
        self.absolutePath = absolutePath
        self.size = size
        self.modifiedAt = modifiedAt
        self.promoted = promoted
        self.sourceSessionId = sourceSessionId
        self.keptFrom = keptFrom
        self.origin = origin
        self.canOpenInDesign = canOpenInDesign
        self.lineage = lineage
        self.lineageFacts = lineageFacts
        self.inContext = inContext
    }

    /// Lenient wire decode: an entry without a path, area or absolute path is dropped.
    init?(wire: [String: Any]) {
        guard let path = wire["path"] as? String, !path.isEmpty,
              let area = (wire["area"] as? String).flatMap(Area.init(rawValue:)),
              let absolutePath = wire["absolutePath"] as? String, !absolutePath.isEmpty else {
            return nil
        }
        self.init(
            path: path,
            area: area,
            absolutePath: absolutePath,
            size: (wire["size"] as? NSNumber)?.intValue ?? 0,
            modifiedAt: (wire["modifiedAt"] as? NSNumber)?.doubleValue ?? 0,
            promoted: wire["promoted"] as? Bool ?? false,
            sourceSessionId: (wire["sourceSessionId"] as? String)?.nilIfEmpty,
            keptFrom: (wire["keptFrom"] as? String)?.nilIfEmpty,
            origin: LibraryOrigin(wire: wire["origin"]),
            canOpenInDesign: wire["canOpenInDesign"] as? Bool ?? false,
            lineage: ArtifactLineage(wire: wire["lineage"]),
            lineageFacts: ArtifactLineageFacts(wire: wire["lineageFacts"]),
            inContext: wire["inContext"] as? Bool ?? false
        )
    }
}

/// `listChatFiles` result for one session (entries newest first).
struct ChatFilesListing: Hashable, Sendable {
    let sessionId: String
    let sessionRoot: String
    let libraryRoot: String
    let entries: [ChatFileEntry]

    /// Where files this chat kept used to be (standardized absolute path in the chat's folder) → where they are
    /// now: the transcript of earlier turns still names the old place.
    var keptRedirects: [String: String] {
        var redirects: [String: String] = [:]
        for entry in entries {
            guard let from = entry.keptFrom else { continue }
            let old = (sessionRoot as NSString).appendingPathComponent(from)
            redirects[ChatDeliverablePolicy.standardizedAbsolutePath(old)] = ChatDeliverablePolicy.standardizedAbsolutePath(entry.absolutePath)
        }
        return redirects
    }

    /// Decodes the `result` of a `listChatFiles` action.
    static func decode(_ raw: Any?, sessionId: String) throws -> ChatFilesListing {
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "Could not list the chat's files"))
        }
        guard let sessionRoot = result["sessionRoot"] as? String,
              let libraryRoot = result["libraryRoot"] as? String else {
            throw APIError.decodingError
        }
        let entries = (result["entries"] as? [[String: Any]] ?? []).compactMap(ChatFileEntry.init(wire:))
        return ChatFilesListing(
            sessionId: sessionId,
            sessionRoot: sessionRoot,
            libraryRoot: libraryRoot,
            entries: entries
        )
    }
}

/// `promoteChatArtifact` (Keep) result: where the file went.
struct ChatFileKeep: Equatable, Sendable {
    /// `library/…` ref of the kept file.
    let path: String
    let absolutePath: String
    /// The ref it had in the chat.
    let oldPath: String?

    static func decode(_ raw: Any?) throws -> ChatFileKeep {
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "Could not save the file to the project"))
        }
        guard let path = result["path"] as? String, let absolutePath = result["absolutePath"] as? String else {
            throw APIError.decodingError
        }
        return ChatFileKeep(path: path, absolutePath: absolutePath, oldPath: (result["oldPath"] as? String)?.nilIfEmpty)
    }
}

/// The chat-files runtime port. Injected so `ChatFilesStore` is testable without IPC.
@MainActor
protocol ChatFilesProviding: ProjectFileStateProviding {
    func listChatFiles(sessionId: String) async throws -> ChatFilesListing
    func keepChatFile(sessionId: String, path: String) async throws -> ChatFileKeep
    func removeChatLibraryEntry(sessionId: String, path: String) async throws
    /// Deletes like `removeChatLibraryEntry` and reports where the entry went (`deletedId`), for an "Undo".
    func deleteChatLibraryEntry(sessionId: String, path: String) async throws -> ChatFileDeletion
}

extension ChatFilesProviding {
    func deleteChatLibraryEntry(sessionId: String, path: String) async throws -> ChatFileDeletion {
        try await removeChatLibraryEntry(sessionId: sessionId, path: path)
        return ChatFileDeletion(deletedId: nil)
    }
}

extension MokunAPIService: ChatFilesProviding {
    func listChatFiles(sessionId: String) async throws -> ChatFilesListing {
        let raw = try await performActionRaw(method: "listChatFiles", params: ["sessionId": sessionId])
        return try ChatFilesListing.decode(raw, sessionId: sessionId)
    }

    func keepChatFile(sessionId: String, path: String) async throws -> ChatFileKeep {
        let raw = try await performActionRaw(
            method: "promoteChatArtifact",
            params: ["sessionId": sessionId, "path": path]
        )
        return try ChatFileKeep.decode(raw)
    }

    func removeChatLibraryEntry(sessionId: String, path: String) async throws {
        let raw = try await performActionRaw(
            method: "removeChatLibraryEntry",
            params: ["sessionId": sessionId, "path": path]
        )
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "Could not delete the file"))
        }
    }
}

extension MokunAPIService {
    /// Cuts a copied page's link to its source (`disconnectArtifactCopy`): the page keeps its files and loses its
    /// lineage; the listings re-read on the runtime's files revision.
    func disconnectArtifactCopy(sessionId: String, ref: String) async throws {
        let raw = try await performActionRaw(
            method: "disconnectArtifactCopy",
            params: ["sessionId": sessionId, "ref": ref]
        )
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "Could not disconnect the page"))
        }
    }
}

// MARK: - Library page (`listProjectArtifacts`)

/// Which projects the Library page lists.
enum ProjectArtifactScope: String, CaseIterable, Sendable {
    case project
    case all
}

/// One file of a chat project: a file kept in the project (`library/…`) or a file a chat
/// produced and did not keep (`artifacts/…`, `skill_output/…` — never uploads).
struct ProjectArtifactEntry: Hashable, Sendable, Identifiable {
    /// Ref, area, size, kept state — the `listChatFiles` entry shape.
    let file: ChatFileEntry
    let projectId: String
    /// Session entries: the chat that made it. Library entries: the chat that kept it.
    let sessionId: String?
    let sessionTitle: String?
    /// HTML artifacts: the structured spec its manifest declares (`dashboard`, `whiteboard`).
    let specKind: String?

    var id: String { file.absolutePath }

    init(file: ChatFileEntry, projectId: String, sessionId: String? = nil, sessionTitle: String? = nil, specKind: String? = nil) {
        self.file = file
        self.projectId = projectId
        self.sessionId = sessionId
        self.sessionTitle = sessionTitle
        self.specKind = specKind
    }

    init?(wire: [String: Any]) {
        guard let file = ChatFileEntry(wire: wire),
              let projectId = (wire["projectId"] as? String)?.nilIfEmpty else { return nil }
        self.init(
            file: file,
            projectId: projectId,
            sessionId: (wire["sessionId"] as? String)?.nilIfEmpty,
            sessionTitle: (wire["sessionTitle"] as? String)?.nilIfEmpty,
            specKind: (wire["specKind"] as? String)?.nilIfEmpty
        )
    }
}

/// `listProjectArtifacts` result: newest first, capped (`truncated`).
struct ProjectArtifactsListing: Hashable, Sendable {
    struct Project: Hashable, Sendable {
        let id: String
        let name: String
        let libraryRoot: String
    }

    let scope: ProjectArtifactScope
    /// The project asked for (nil = the one the runtime serves).
    let requestedProjectId: String?
    let projects: [Project]
    let entries: [ProjectArtifactEntry]
    let truncated: Bool

    func projectName(_ id: String) -> String? {
        projects.first { $0.id == id }?.name
    }

    func replacing(_ entries: [ProjectArtifactEntry]) -> ProjectArtifactsListing {
        ProjectArtifactsListing(
            scope: scope, requestedProjectId: requestedProjectId, projects: projects, entries: entries, truncated: truncated
        )
    }

    static func decode(_ raw: Any?, scope: ProjectArtifactScope, projectId: String?) throws -> ProjectArtifactsListing {
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "Could not list the project's files"))
        }
        let projects = (result["projects"] as? [[String: Any]] ?? []).compactMap { row -> Project? in
            guard let id = row["id"] as? String, !id.isEmpty else { return nil }
            return Project(id: id, name: row["name"] as? String ?? id, libraryRoot: row["libraryRoot"] as? String ?? "")
        }
        return ProjectArtifactsListing(
            scope: scope,
            requestedProjectId: projectId,
            projects: projects,
            entries: (result["entries"] as? [[String: Any]] ?? []).compactMap(ProjectArtifactEntry.init(wire:)),
            truncated: result["truncated"] as? Bool ?? false
        )
    }
}

/// `mergeChatLibraryCopies` result: how many copies of older keeps became one kept file, and the pairs that
/// differ and were left as they are.
struct ChatLibraryMerge: Equatable, Sendable {
    let merged: Int
    let differing: Int

    static func decode(_ raw: Any?) throws -> ChatLibraryMerge {
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "Could not tidy up the project's files"))
        }
        return ChatLibraryMerge(
            merged: (result["merged"] as? NSNumber)?.intValue ?? 0,
            differing: (result["differing"] as? [Any])?.count ?? 0
        )
    }
}

/// The files lists' runtime port (listing, the clean-up of older copies, and the chat-files actions).
@MainActor
protocol ProjectArtifactsProviding: ChatFilesProviding {
    func listProjectArtifacts(projectId: String?, scope: ProjectArtifactScope) async throws -> ProjectArtifactsListing
    func mergeChatLibraryCopies(projectId: String?) async throws -> ChatLibraryMerge
    /// Copies a file or folder into the project's files (`addChatProjectLibraryFile`); a refusal throws the runtime's text.
    func addChatProjectLibraryFile(projectId: String, path: String) async throws -> ChatLibraryAdd
}

extension ProjectArtifactsProviding {
    /// Ports that list only (offscreen renders, older test doubles) cannot add.
    func addChatProjectLibraryFile(projectId: String, path: String) async throws -> ChatLibraryAdd {
        throw APIError.serverError(String(localized: "Files cannot be added here."))
    }
}

extension EnvironmentValues {
    /// Where the Library page and a project home's Files tab list files from, when not the runtime connection
    /// (offscreen renders list invented files).
    @Entry var projectArtifactsProvider: (any ProjectArtifactsProviding)?
}

extension MokunAPIService: ProjectArtifactsProviding {
    func listProjectArtifacts(projectId: String?, scope: ProjectArtifactScope) async throws -> ProjectArtifactsListing {
        var params: [String: Any] = ["scope": scope.rawValue]
        if let projectId { params["projectId"] = projectId }
        let raw = try await performActionRaw(method: "listProjectArtifacts", params: params)
        return try ProjectArtifactsListing.decode(raw, scope: scope, projectId: projectId)
    }

    func mergeChatLibraryCopies(projectId: String?) async throws -> ChatLibraryMerge {
        let raw = try await performActionRaw(
            method: "mergeChatLibraryCopies",
            params: projectId.map { ["projectId": $0] } ?? [:]
        )
        return try ChatLibraryMerge.decode(raw)
    }

    func addChatProjectLibraryFile(projectId: String, path: String) async throws -> ChatLibraryAdd {
        let raw = try await performActionRaw(method: "addChatProjectLibraryFile", params: ["id": projectId, "path": path])
        return try ChatLibraryAdd.decode(raw)
    }
}

// MARK: - Search palette (`searchEverything`)

/// One ⌘K palette hit. The runtime ranks and caps every group
/// (`agent/global-search.ts`); the palette only lays them out.
struct GlobalSearchHit: Identifiable, Hashable, Sendable {
    enum Kind: String, Sendable {
        case chat
        case project
        case artifact
    }

    let kind: Kind
    /// Chat: session id. Project: project id. Artifact: absolute path.
    let hitId: String
    let title: String
    /// The matching transcript passage, a project summary or the chat that made a file.
    let subtitle: String
    /// Milliseconds since the epoch.
    let modifiedAt: Double
    /// Absent for chats of the code workspace the runtime serves.
    let projectId: String?
    let projectName: String?
    let sessionId: String?
    let archived: Bool
    /// Milliseconds since the epoch; chats the runtime lists as archived.
    let archivedAt: Double?
    /// Chats: `title`, `semantic`, `lexical` or `recent`.
    let matchType: String?
    /// A Design tab project, or a chat / file of one.
    let isDesign: Bool
    let icon: String?
    let color: String?
    let chatCount: Int?
    /// Artifacts: the `listProjectArtifacts` entry fields.
    let path: String?
    let area: ChatFileEntry.Area?
    let absolutePath: String?
    let specKind: String?
    let sessionTitle: String?
    /// UTF-16 spans of `title` / `subtitle` the query matched literally (absent for semantic and recent hits).
    let titleRanges: [Range<Int>]
    let subtitleRanges: [Range<Int>]

    var id: String { "\(kind.rawValue):\(hitId)" }
    var isSemantic: Bool { matchType == "semantic" }

    init?(wire: [String: Any], kind: Kind) {
        guard wire["kind"] as? String == kind.rawValue,
              let hitId = (wire["id"] as? String)?.nilIfEmpty,
              let title = wire["title"] as? String else { return nil }
        let text = { (key: String) in (wire[key] as? String)?.nilIfEmpty }
        self.kind = kind
        self.hitId = hitId
        self.title = title
        subtitle = wire["subtitle"] as? String ?? ""
        modifiedAt = (wire["modifiedAt"] as? NSNumber)?.doubleValue ?? 0
        projectId = text("projectId")
        projectName = text("projectName")
        sessionId = text("sessionId")
        archived = wire["archived"] as? Bool ?? false
        archivedAt = (wire["archivedAt"] as? NSNumber)?.doubleValue
        matchType = text("matchType")
        isDesign = wire["design"] as? Bool ?? false
        icon = text("icon")
        color = text("color")
        chatCount = (wire["chatCount"] as? NSNumber)?.intValue
        path = text("path")
        area = text("area").flatMap(ChatFileEntry.Area.init(rawValue:))
        absolutePath = text("absolutePath")
        specKind = text("specKind")
        sessionTitle = text("sessionTitle")
        titleRanges = Self.ranges(wire["titleRanges"])
        subtitleRanges = Self.ranges(wire["subtitleRanges"])
        if kind == .artifact, path == nil || absolutePath == nil || projectId == nil { return nil }
    }

    /// `[[start, end], …]` from the wire; a malformed pair is dropped.
    private static func ranges(_ raw: Any?) -> [Range<Int>] {
        (raw as? [[NSNumber]] ?? []).compactMap { pair in
            guard pair.count == 2, pair[0].intValue >= 0, pair[1].intValue > pair[0].intValue else { return nil }
            return pair[0].intValue..<pair[1].intValue
        }
    }

    /// The Library page's entry for an artifact hit (kind icon, Canvas open).
    var artifactEntry: ProjectArtifactEntry? {
        guard kind == .artifact, let path, let absolutePath, let projectId else { return nil }
        let file = ChatFileEntry(
            path: path,
            area: area ?? (path.hasPrefix("library/") ? .library : .session),
            absolutePath: absolutePath,
            size: 0,
            modifiedAt: modifiedAt
        )
        return ProjectArtifactEntry(
            file: file,
            projectId: projectId,
            sessionId: sessionId,
            sessionTitle: sessionTitle,
            specKind: specKind
        )
    }
}

/// `searchEverything` result: ranked chats, projects and artifacts (empty query: recent ones).
struct GlobalSearchResult: Hashable, Sendable {
    var query = ""
    var chats: [GlobalSearchHit] = []
    var projects: [GlobalSearchHit] = []
    var artifacts: [GlobalSearchHit] = []
    /// How many hits match in all, per requested group; empty from a runtime that does not say.
    var totals: [GlobalSearchHit.Kind: Int] = [:]
    /// Groups whose total is a lower bound ("50+").
    var totalsAtLeast: Set<GlobalSearchHit.Kind> = []
    /// What exists (scopes and kinds worth offering); nil from an older runtime.
    var inventory: GlobalSearchInventory?

    static let empty = GlobalSearchResult()

    var isEmpty: Bool { chats.isEmpty && projects.isEmpty && artifacts.isEmpty }

    static func decode(_ raw: Any?) throws -> GlobalSearchResult {
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        let group = { (key: String, kind: GlobalSearchHit.Kind) in
            (result[key] as? [[String: Any]] ?? []).compactMap { GlobalSearchHit(wire: $0, kind: kind) }
        }
        return GlobalSearchResult(
            query: result["query"] as? String ?? "",
            chats: group("chats", .chat),
            projects: group("projects", .project),
            artifacts: group("artifacts", .artifact),
            totals: decodeSearchTotals(result["totals"]),
            totalsAtLeast: Set((result["totalsAtLeast"] as? [String] ?? []).compactMap(GlobalSearchHit.Kind.init(rawValue:))),
            inventory: GlobalSearchInventory(wire: result["inventory"])
        )
    }
}

private func decodeSearchTotals(_ raw: Any?) -> [GlobalSearchHit.Kind: Int] {
    var out: [GlobalSearchHit.Kind: Int] = [:]
    for (key, value) in raw as? [String: Any] ?? [:] {
        if let kind = GlobalSearchHit.Kind(rawValue: key), let count = (value as? NSNumber)?.intValue { out[kind] = count }
    }
    return out
}

extension MokunAPIService {
    /// The ⌘K palette's search. `fresh` re-lists chats, projects and files
    /// (sent once per opening); later keystrokes reuse that listing. `scope`
    /// and `kinds` narrow it on the runtime; `limit` caps each group.
    func searchEverything(
        query: String,
        fresh: Bool,
        scope: GlobalSearchScope = .all,
        kinds: [GlobalSearchHit.Kind]? = nil,
        limit: Int? = nil
    ) async throws -> GlobalSearchResult {
        var params: [String: Any] = ["query": query, "scope": scope.rawValue]
        if fresh { params["fresh"] = true }
        if let kinds { params["kinds"] = kinds.map(\.rawValue) }
        if let limit { params["limit"] = limit }
        let raw = try await performActionRaw(method: "searchEverything", params: params)
        return try GlobalSearchResult.decode(raw)
    }
}
