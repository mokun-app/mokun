import MokunGUIKit
import Foundation

/// How the files list lays its files out; remembered per app (`MokunDefaultsKey.projectFilesViewMode`).
enum ProjectFilesViewMode: String, CaseIterable, Sendable {
    case list
    case grid

    static func stored(_ raw: String) -> ProjectFilesViewMode { ProjectFilesViewMode(rawValue: raw) ?? .list }
}

extension ProjectArtifactEntry {
    var category: LibraryCategory { LibraryCategory.of(path: file.path, specKind: specKind) }
    /// Lives in the project (`library/…`): kept by a chat, or handed over by a design.
    var isKept: Bool { file.isKept }
    /// Every chat of the project knows this file (the runtime's `inContext`).
    var isInContext: Bool { file.inContext }
    /// An older copy under the project's `documents/`: no chat-file ref, no Keep or Delete.
    var isDocument: Bool { file.area == .document }
    var fileName: String { URL(fileURLWithPath: file.absolutePath).lastPathComponent }

    /// The row's model: refs drive Keep and Delete exactly as in the inspector.
    var inspectorArtifact: InspectorArtifact {
        var artifact = InspectorArtifact(
            id: file.absolutePath,
            path: file.absolutePath,
            source: sessionTitle ?? String(localized: "Chat"),
            origin: .generated,
            ref: file.path
        )
        artifact.apply(file)
        return artifact
    }

    /// The same file after the runtime marked it In context, or took it out again.
    func settingInContext(_ value: Bool) -> ProjectArtifactEntry {
        ProjectArtifactEntry(
            file: ChatFileEntry(
                path: file.path, area: file.area, absolutePath: file.absolutePath, size: file.size,
                modifiedAt: file.modifiedAt, promoted: file.promoted, sourceSessionId: file.sourceSessionId,
                keptFrom: file.keptFrom, origin: file.origin, canOpenInDesign: file.canOpenInDesign,
                lineage: file.lineage, lineageFacts: file.lineageFacts, inContext: value
            ),
            projectId: projectId, sessionId: sessionId, sessionTitle: sessionTitle, specKind: specKind
        )
    }

    /// The same file after a keep moved it into the project.
    func kept(as keep: ChatFileKeep) -> ProjectArtifactEntry {
        ProjectArtifactEntry(
            file: ChatFileEntry(
                path: keep.path,
                area: .library,
                absolutePath: keep.absolutePath,
                size: file.size,
                modifiedAt: file.modifiedAt,
                promoted: true,
                sourceSessionId: sessionId,
                keptFrom: file.path,
                origin: sessionId.map { .chat(sessionId: $0) },
                canOpenInDesign: file.canOpenInDesign
            ),
            projectId: projectId,
            sessionId: sessionId,
            sessionTitle: sessionTitle,
            specKind: specKind
        )
    }
}

/// Pure files-list logic: filter, search, counts, order and the chat a delete addresses.
enum LibraryCatalog {
    typealias Counts = LibraryFileCounts

    static func counts(_ entries: [ProjectArtifactEntry]) -> Counts {
        Counts(
            all: entries.count,
            kept: entries.filter(\.isKept).count,
            fromChats: entries.filter(\.file.isFromChat).count,
            inContext: entries.filter(\.isInContext).count
        )
    }

    /// Chips worth showing: categories present in `entries`, in chip order.
    static func categories(in entries: [ProjectArtifactEntry]) -> [LibraryCategory] {
        LibraryCategory.present(in: entries.map(\.category))
    }

    /// One project chip of the all-projects Library page.
    struct ProjectFileCount: Equatable, Identifiable {
        let id: String
        let name: String
        let count: Int
    }

    /// A chip per project that has files, in the listing's (sidebar) order; the selected one stays even at 0.
    /// Empty unless two projects have files (one project has nothing to choose between) or one is selected, so
    /// the filter can always be taken off. `entries` are filtered by chat only, never by project, kind or type.
    static func projectChips(
        _ entries: [ProjectArtifactEntry], projects: [ProjectArtifactsListing.Project], selected: String?
    ) -> [ProjectFileCount] {
        var counts: [String: Int] = [:]
        for entry in entries { counts[entry.projectId, default: 0] += 1 }
        let chips = projects
            .map { ProjectFileCount(id: $0.id, name: $0.name, count: counts[$0.id] ?? 0) }
            .filter { $0.count > 0 || $0.id == selected }
        guard selected != nil || chips.count >= 2 else { return [] }
        return chips
    }

    /// `kept` / `category` nil = all; `sessionId` limits to the files one chat made, `projectId` to one
    /// project's. The query matches the file name, the chat title or the project name, case- and
    /// diacritic-insensitively. Newest change first.
    static func filter(
        _ entries: [ProjectArtifactEntry],
        kind: ProjectFilesFilter = .all,
        category: LibraryCategory?,
        sessionId: String? = nil,
        projectId: String? = nil,
        query: String,
        projectName: (String) -> String? = { _ in nil }
    ) -> [ProjectArtifactEntry] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return entries.filter { entry in
            switch kind {
            case .all: break
            case .kept: if !entry.isKept { return false }
            case .inContext: if !entry.isInContext { return false }
            case .fromChats: if !entry.file.isFromChat { return false }
            }
            if let category, entry.category != category { return false }
            if let sessionId, entry.sessionId != sessionId { return false }
            if let projectId, entry.projectId != projectId { return false }
            guard !needle.isEmpty else { return true }
            return [entry.fileName, entry.sessionTitle, projectName(entry.projectId)]
                .compactMap { $0 }
                .contains { $0.range(of: needle, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
        }
        .sorted { $0.file.modifiedAt > $1.file.modifiedAt }
    }

    /// `removeChatLibraryEntry` names a chat of the entry's project: the one it
    /// came from, else any chat of that project in the listing, else the
    /// displayed chat when it belongs to that project. nil = cannot delete.
    static func removalSessionId(
        for entry: ProjectArtifactEntry,
        in entries: [ProjectArtifactEntry],
        displayedSessionId: String?,
        displayedProjectId: String?
    ) -> String? {
        if let sessionId = entry.sessionId { return sessionId }
        if let sibling = entries.first(where: { $0.projectId == entry.projectId && $0.sessionId != nil }) {
            return sibling.sessionId
        }
        guard let displayedSessionId, !displayedSessionId.isEmpty, displayedProjectId == entry.projectId else { return nil }
        return displayedSessionId
    }
}

/// How the lists say when a file changed.
enum LibraryDates {
    /// "Nov 8" for a time in milliseconds since the epoch; empty when the listing gave none.
    static func short(_ millis: Double) -> String {
        guard millis > 0 else { return "" }
        return Date(timeIntervalSince1970: millis / 1000).formatted(.dateTime.month(.abbreviated).day())
    }

    /// "2 hr. ago", "yesterday" or "now" for a time in milliseconds since the epoch; empty when the listing gave none.
    static func relative(_ millis: Double, now: Date = Date()) -> String {
        guard millis > 0 else { return "" }
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .short
        formatter.dateTimeStyle = .named
        // Clocks differ by a moment; nothing listed lies ahead.
        return formatter.localizedString(for: min(Date(timeIntervalSince1970: millis / 1000), now), relativeTo: now)
    }
}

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
