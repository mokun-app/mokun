import MokunGUIKit
import Foundation

/// One file of the Mac's Library (`listProjectArtifacts`, projected for the phone): a chat's deliverable
/// (`artifacts/…`, `skill_output/…`), a file saved to its project (`library/…`), or an older project document.
/// Refs only; the Mac's paths never reach the phone.
struct LibraryEntry: Decodable, Identifiable, Hashable {
    let path: String
    let area: String
    let size: Int?
    let modifiedAt: Double?
    let projectId: String
    /// A chat's file: the chat that made it. A saved file: the chat it was saved from, when recorded.
    let sessionId: String?
    let sessionTitle: String?
    /// HTML pages: the structured spec the page declares (a dashboard, a whiteboard).
    let specKind: String?
    let inContext: Bool?
    let origin: ChatFileOrigin?

    /// The same ref can stand in two chats or two projects.
    var id: String { "\(projectId)/\(sessionId ?? "")/\(path)" }
    var name: String { path.components(separatedBy: "/").last ?? path }
    var category: LibraryCategory { LibraryCategory.of(path: path, specKind: specKind) }
    /// Lives in the project (`library/…`): saved by a chat, or handed over by a design or an automation.
    var isKept: Bool { area == "library" }
    /// Still only in the chat that made it.
    var isFromChat: Bool { area == "session" }
    var isInContext: Bool { inContext == true }

    /// The chat-file row the preview reads.
    var artifact: ArtifactEntry {
        ArtifactEntry(path: path, size: size, modifiedAt: modifiedAt, inContext: inContext, origin: origin)
    }
}

struct LibraryListing: Decodable, Equatable {
    struct Project: Decodable, Equatable, Identifiable {
        let id: String
        let name: String
    }

    let entries: [LibraryEntry]
    let projects: [Project]
    /// The Mac listed only the newest files.
    let truncated: Bool

    func projectName(_ id: String) -> String? { projects.first { $0.id == id }?.name }
}

/// A Library file the preview opens: through the artifacts route of a chat of its project.
struct LibraryOpenTarget: Identifiable, Hashable {
    let sessionId: String
    let entry: LibraryEntry
    var id: String { entry.id }
}

/// The Library page's pure logic, the Mac's `LibraryCatalog` rules on the phone's entry: counts, filters,
/// search, project chips, and the chat a file is read through.
enum CompanionLibrary {
    /// The `listProjectArtifacts` reply; nil when the Mac refused or failed it.
    static func decode(reply data: Data) -> LibraryListing? {
        struct Body: Decodable {
            let success: Bool?
            let entries: [LossySlot<LibraryEntry>]?
            let projects: [LossySlot<LibraryListing.Project>]?
            let truncated: Bool?
        }
        struct Reply: Decodable { let result: Body? }
        guard let body = (try? JSONDecoder().decode(Reply.self, from: data))?.result, body.success != false,
              let entries = body.entries else { return nil }
        return LibraryListing(
            entries: entries.compactMap(\.value), projects: (body.projects ?? []).compactMap(\.value),
            truncated: body.truncated ?? false)
    }

    static func counts(_ entries: [LibraryEntry]) -> LibraryFileCounts {
        LibraryFileCounts(
            all: entries.count, kept: entries.filter(\.isKept).count,
            fromChats: entries.filter(\.isFromChat).count, inContext: entries.filter(\.isInContext).count)
    }

    /// The type chips worth offering for `entries`.
    static func categories(in entries: [LibraryEntry]) -> [LibraryCategory] {
        LibraryCategory.present(in: entries.map(\.category))
    }

    struct ProjectChip: Equatable, Identifiable {
        let id: String
        let name: String
        let count: Int
    }

    /// A chip per project that has files, in the listing's order; the selected one stays even at 0. None unless
    /// two projects have files or one is selected, so the filter can always be taken off.
    static func projectChips(
        _ entries: [LibraryEntry], projects: [LibraryListing.Project], selected: String?
    ) -> [ProjectChip] {
        var counts: [String: Int] = [:]
        for entry in entries { counts[entry.projectId, default: 0] += 1 }
        let chips = projects
            .map { ProjectChip(id: $0.id, name: $0.name, count: counts[$0.id] ?? 0) }
            .filter { $0.count > 0 || $0.id == selected }
        guard selected != nil || chips.count >= 2 else { return [] }
        return chips
    }

    /// `category` nil = every type, `projectId` nil = every project. The query matches the file name, the chat
    /// title or the project name, case- and diacritic-insensitively. Newest change first.
    static func filter(
        _ entries: [LibraryEntry], kind: ProjectFilesFilter, category: LibraryCategory?, projectId: String?,
        query: String, projectName: (String) -> String?
    ) -> [LibraryEntry] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return entries.filter { entry in
            switch kind {
            case .all: break
            case .kept: if !entry.isKept { return false }
            case .inContext: if !entry.isInContext { return false }
            case .fromChats: if !entry.isFromChat { return false }
            }
            if let category, entry.category != category { return false }
            if let projectId, entry.projectId != projectId { return false }
            guard !needle.isEmpty else { return true }
            return [entry.name, entry.sessionTitle, projectName(entry.projectId)]
                .compactMap { $0 }
                .contains { $0.range(of: needle, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
        }
        .sorted { ($0.modifiedAt ?? 0) > ($1.modifiedAt ?? 0) }
    }

    /// The chat whose artifacts route serves `entry`: a chat's file through that chat; a saved file through the
    /// chat it came from, else any chat of its project (the route resolves `library/…` in the chat's project).
    /// nil for an older project document, which has no chat ref, or a project the phone lists no chat of.
    static func readingSessionId(for entry: LibraryEntry, sessions: [SessionSummary]) -> String? {
        switch entry.area {
        case "session":
            return entry.sessionId
        case "library":
            if let id = entry.sessionId, sessions.contains(where: { $0.id == id }) { return id }
            return sessions.first { !$0.isCode && ($0.projectId ?? ChatProjectCatalog.genericId) == entry.projectId }?.id
        default:
            return nil
        }
    }
}
