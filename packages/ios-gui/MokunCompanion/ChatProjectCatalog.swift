import Foundation

/// One row of the Mac's project catalog (`listProjects`): what exists today, whatever the chats say.
struct ChatProjectEntry: Decodable, Equatable {
    let id: String
    let name: String
    let workspaceRoot: String?
    let icon: String?
    let color: String?
    let pinned: Bool
    /// A Design-tab project (one design): the chat lists skip it, the Designs page lists it.
    let isDesign: Bool
    /// The Design-tab folder the design sits in; nil for a loose design.
    let designFolderId: String?
    /// The project is archived: it leaves the project list and stays reachable through "Archived projects".
    let archived: Bool
    /// What the project is for, as its record states it; empty when it has none.
    let purpose: String
    /// Files the project keeps in context (`documentCount`).
    let fileCount: Int
    /// The record states standing instructions (`instructionMarker`).
    let hasInstructions: Bool
    /// The row's place in the Mac's display order; nil from a Mac that does not send it.
    let order: Int?

    private enum CodingKeys: String, CodingKey {
        case id, name, workspaceRoot, icon, color, pinned, design, archived, summary, documentCount, instructionMarker, order
    }
    private struct DesignFact: Decodable { let folderId: String? }

    init(id: String, name: String, workspaceRoot: String? = nil, icon: String? = nil, color: String? = nil,
         pinned: Bool = false, isDesign: Bool = false, designFolderId: String? = nil, archived: Bool = false,
         purpose: String = "", fileCount: Int = 0, hasInstructions: Bool = false, order: Int? = nil) {
        self.id = id
        self.name = name
        self.workspaceRoot = workspaceRoot
        self.icon = icon
        self.color = color
        self.pinned = pinned
        self.isDesign = isDesign
        self.designFolderId = designFolderId
        self.archived = archived
        self.purpose = purpose
        self.fileCount = fileCount
        self.hasInstructions = hasInstructions
        self.order = order
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = (try? c.decode(String.self, forKey: .name)) ?? id
        workspaceRoot = try? c.decodeIfPresent(String.self, forKey: .workspaceRoot)
        icon = try? c.decodeIfPresent(String.self, forKey: .icon)
        color = try? c.decodeIfPresent(String.self, forKey: .color)
        pinned = (try? c.decodeIfPresent(Bool.self, forKey: .pinned)) ?? false
        let design = try? c.decodeIfPresent(DesignFact.self, forKey: .design)
        isDesign = design != nil
        designFolderId = design?.folderId
        archived = (try? c.decodeIfPresent(Bool.self, forKey: .archived)) ?? false
        purpose = ((try? c.decodeIfPresent(String.self, forKey: .summary)) ?? nil)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        fileCount = (try? c.decodeIfPresent(Int.self, forKey: .documentCount)) ?? 0
        hasInstructions = ((try? c.decodeIfPresent(String.self, forKey: .instructionMarker)) ?? nil) != nil
        order = try? c.decodeIfPresent(Int.self, forKey: .order)
    }
}

extension ChatProjectEntry {
    /// The rows of a `listProjects` reply; a row a newer Mac reshapes is skipped, not fatal.
    static func decodeList(reply data: Data) -> [ChatProjectEntry]? {
        struct Row: Decodable {
            let entry: ChatProjectEntry?
            init(from decoder: Decoder) { entry = try? ChatProjectEntry(from: decoder) }
        }
        struct Rows: Decodable { let projects: [Row] }
        struct Reply: Decodable { let result: Rows? }
        return (try? JSONDecoder().decode(Reply.self, from: data))?.result?.projects.compactMap(\.entry)
    }

    /// The names of the Design tab's folders in a `listProjects` reply, by folder id.
    static func decodeDesignFolderNames(reply data: Data) -> [String: String] {
        struct Folder: Decodable { let id: String?; let name: String? }
        struct Rows: Decodable { let designFolders: [Folder]? }
        struct Reply: Decodable { let result: Rows? }
        let folders = (try? JSONDecoder().decode(Reply.self, from: data))?.result?.designFolders ?? []
        return Dictionary(
            folders.compactMap { folder in folder.id.flatMap { id in folder.name.map { (id, $0) } } },
            uniquingKeysWith: { first, _ in first })
    }
}

/// The project list the phone shows, taken from the Mac's catalog. A chat whose project no longer
/// exists is the leftover of a deleted project and has no home on the Mac either, so it is not listed.
/// Without a catalog (offline, an older Mac) the chats' own project fields stand in.
enum ChatProjectCatalog {
    static let genericId = "default-chat"

    /// The chats the phone lists, each carrying its project's current name, icon, colour and pin.
    static func reconcile(_ sessions: [SessionSummary], catalog: [ChatProjectEntry]?) -> [SessionSummary] {
        let chats = sessions.filter { !$0.isDesignProject }
        guard let catalog else { return chats }
        let byId = Dictionary(catalog.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return chats.compactMap { chat in
            // A code chat belongs to a repo, which the chat project catalog never lists.
            if chat.isCode { return chat }
            let id = chat.projectId ?? genericId
            if id == genericId { return chat }
            guard let project = byId[id], !project.isDesign else { return nil }
            return SessionSummary(
                id: chat.id, title: chat.title, projectName: project.name, messageCount: chat.messageCount,
                updatedAt: chat.updatedAt, projectId: chat.projectId, workspaceRoot: chat.workspaceRoot,
                kind: chat.kind, projectIcon: project.icon, projectColor: project.color,
                projectPinned: project.pinned, archivedAt: chat.archivedAt, pinnedAt: chat.pinnedAt,
                origin: chat.origin, preview: chat.preview, projectDesign: chat.projectDesign)
        }
    }

    /// The projects the phone lists: pinned first, then in the Mac's order, else (no catalog, or a Mac that
    /// sends no order) by recent activity. With a catalog every real project appears, chats or not; without one only projects that have chats do. Chats without a project belong to
    /// no group, a design project and an archived one never list (`archivedGroups`).
    static func groups(sessions: [SessionSummary], catalog: [ChatProjectEntry]?) -> [ChatProjectGroup] {
        let grouped = Dictionary(grouping: sessions.filter { !$0.isCode && $0.hasProject }) { $0.projectId ?? genericId }
        let byId = Dictionary((catalog ?? []).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let ids = catalog.map { entries in
            Set(entries.filter { !$0.isDesign && !$0.archived && $0.id != genericId }.map(\.id)).union(grouped.keys)
        } ?? Set(grouped.keys)
        return ids.filter { byId[$0]?.archived != true }.map { id -> ChatProjectGroup in
            let rows = grouped[id] ?? []
            let entry = byId[id]
            let sessionName = rows.compactMap(\.projectName).first { !$0.isEmpty }
            return ChatProjectGroup(
                id: id,
                name: entry?.name ?? sessionName ?? id,
                sessions: rows,
                workspaceRoot: entry?.workspaceRoot ?? rows.compactMap(\.workspaceRoot).first,
                icon: entry?.icon ?? rows.compactMap(\.projectIcon).first,
                color: entry?.color ?? rows.compactMap(\.projectColor).first,
                pinned: entry?.pinned ?? rows.contains { $0.projectPinned == true },
                purpose: entry?.purpose ?? "", fileCount: entry?.fileCount ?? 0,
                hasInstructions: entry?.hasInstructions ?? false)
        }.sorted {
            if $0.pinned != $1.pinned { return $0.pinned }
            let places = (byId[$0.id]?.order ?? .max, byId[$1.id]?.order ?? .max)
            if places.0 != places.1 { return places.0 < places.1 }
            if $0.lastActivity != $1.lastActivity { return $0.lastActivity > $1.lastActivity }
            return $0.name < $1.name
        }
    }

    /// The archived projects, by name; only the Mac's catalog knows them.
    static func archivedGroups(sessions: [SessionSummary], catalog: [ChatProjectEntry]?) -> [ChatProjectGroup] {
        (catalog ?? []).filter { $0.archived && !$0.isDesign && $0.id != genericId }.map { entry in
            ChatProjectGroup(
                id: entry.id, name: entry.name, sessions: sessions.filter { $0.projectId == entry.id },
                workspaceRoot: entry.workspaceRoot, icon: entry.icon, color: entry.color, pinned: entry.pinned,
                archived: true, purpose: entry.purpose, fileCount: entry.fileCount,
                hasInstructions: entry.hasInstructions)
        }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    /// Search hits of a project that is gone.
    static func withoutDeleted(_ result: CompanionSearchResult, catalog: [ChatProjectEntry]?) -> CompanionSearchResult {
        guard let catalog else { return result }
        let live = Set(catalog.map(\.id)).union([genericId])
        var kept = result
        kept.chats.removeAll { $0.projectId.map { !live.contains($0) } ?? false }
        kept.projects.removeAll { !live.contains($0.id) }
        kept.artifacts.removeAll { $0.projectId.map { !live.contains($0) } ?? false }
        return kept
    }
}

/// A chat project of the phone's list: its row in the Mac's catalog, with the chats the phone holds for it.
struct ChatProjectGroup: Identifiable, Hashable {
    let id: String
    let name: String
    let sessions: [SessionSummary]
    /// The project's folder on the Mac; the key `deleteProject` names it by.
    let workspaceRoot: String?
    /// Phosphor icon id and palette colour id from the project's manifest.
    let icon: String?
    let color: String?
    var pinned: Bool = false
    var archived: Bool = false
    /// What the project is for; empty when its record states none.
    var purpose: String = ""
    /// Files the project keeps in context.
    var fileCount: Int = 0
    var hasInstructions: Bool = false

    var lastActivity: Double { sessions.compactMap(\.updatedAt).max() ?? 0 }
}

extension SessionSummary {
    /// The chat sits in a project of its own; the shared chat space is no project.
    var hasProject: Bool { projectId.map { $0 != ChatProjectCatalog.genericId } ?? false }
}
