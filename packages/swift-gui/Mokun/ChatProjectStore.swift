// ChatProjectStore.swift
// Projection of the runtime-owned chat projects plus the Mac's active-project choice.
//
// The runtime (`packages/runtime/src/chat/chat-project-index.ts`) is the only writer of
// `Chat Projects/index.json` and the project manifests — the same owner the iOS
// companion and the Tauri client go through. This store reads the index once at
// launch (the chat runtime is started *in* the active project's folder, so the
// Mac needs that folder before any runtime is up) and otherwise reflects
// `listProjects {detail: true}`. Every mutation is an IPC call followed by a refresh.

import Foundation
import Observation

@MainActor
protocol ChatProjectDeletionAPI {
    func deleteProject(projectId: String, workspaceRoot: String) async throws -> Bool
}

/// What `listProjects` returns: the project records and the design folders beside them.
struct ChatProjectIndexRecords {
    var projects: [ChatProject]
    var designFolders: [DesignFolder] = []
}

/// The runtime port for every chat-project mutation. Injected so the store is
/// testable without IPC.
@MainActor
protocol ChatProjectAdministering: AnyObject, ChatProjectDeletionAPI {
    func listChatProjectRecords() async throws -> [ChatProject]
    /// The records and the design folders in one call; ports without folders keep the default.
    func listChatProjectIndex() async throws -> ChatProjectIndexRecords
    /// Design folder calls (`MokunAPIService+DesignFolders.swift`); ports without them throw.
    func createDesignFolder(name: String, icon: String?, color: String?) async throws -> String
    func updateDesignFolder(id: String, fields: [String: Any]) async throws
    func deleteDesignFolder(id: String) async throws
    func moveDesignToFolder(id: String, folderId: String?) async throws
    /// Returns the new project's id. `design` makes it a Design tab project;
    /// `brief` is its first chat's first message, sent by the runtime that serves it.
    func createChatProject(
        name: String, summary: String, icon: String?, color: String?, design: ChatProjectDesign?, brief: String?
    ) async throws -> String
    func updateChatProject(id: String, fields: [String: Any]) async throws
    /// "Save as": a new project with the design, its system and every chat's pages; returns its id.
    func duplicateChatProject(id: String) async throws -> String
    func attachChatProjectDocument(id: String, path: String) async throws
    func removeChatProjectDocument(id: String, storedPath: String) async throws
    func attachChatProjectReadOnlyPath(id: String, path: String) async throws
    func rebuildChatProjectIndex() async throws -> Int
    /// Stamps the record's `lastViewedAt` (runtime `markChatProjectViewed`).
    func markChatProjectViewed(id: String) async throws
    /// The running chat runtime serves project `id` without a relaunch
    /// (runtime `openChatProject`); returns the chat it focused. Throws when
    /// the runtime cannot (an older build) — callers then relaunch.
    func openChatProject(id: String, sessionId: String?) async throws -> String
    /// Stores the sidebar's project order (runtime `reorderChatProjects`); a refusal throws its text.
    func reorderChatProjects(ids: [String]) async throws
}

extension ChatProjectAdministering {
    /// Ports without the call cannot reorder.
    func reorderChatProjects(ids: [String]) async throws {
        throw ChatProjectStore.StoreError.runtimeUnavailable
    }
    func listChatProjectIndex() async throws -> ChatProjectIndexRecords {
        ChatProjectIndexRecords(projects: try await listChatProjectRecords())
    }
    func createDesignFolder(name: String, icon: String?, color: String?) async throws -> String {
        throw ChatProjectStore.StoreError.runtimeUnavailable
    }
    func updateDesignFolder(id: String, fields: [String: Any]) async throws {
        throw ChatProjectStore.StoreError.runtimeUnavailable
    }
    func deleteDesignFolder(id: String) async throws {
        throw ChatProjectStore.StoreError.runtimeUnavailable
    }
    func moveDesignToFolder(id: String, folderId: String?) async throws {
        throw ChatProjectStore.StoreError.runtimeUnavailable
    }
    /// Ports without the call (older runtimes, test doubles) keep the old order.
    func markChatProjectViewed(id: String) async throws {}
    /// Ports without the call relaunch instead.
    func openChatProject(id: String, sessionId: String?) async throws -> String {
        throw ChatProjectStore.StoreError.runtimeUnavailable
    }
}

@MainActor
@Observable
final class ChatProjectStore {
    private(set) var projects: [ChatProject] = []
    /// Design folders of the Design tab's sidebar (never chat projects).
    private(set) var designFolders: [DesignFolder] = []
    private(set) var activeProjectId: String?
    private(set) var deletingProjectIds: Set<String> = []

    /// Set by the app once the runtime is connected; every mutation goes through it.
    weak var runtimeAPI: (any ChatProjectAdministering)?

    private let appSupportRoot: URL
    private let defaults: UserDefaults
    private let fm = FileManager.default

    enum StoreError: LocalizedError {
        case runtimeUnavailable, projectMissing, createdButNotListed

        var errorDescription: String? {
            switch self {
            case .runtimeUnavailable: return String(localized: "Start the runtime before changing projects.")
            case .projectMissing: return String(localized: "The project list is out of date. Try again.")
            case .createdButNotListed:
                return String(localized: "The project was created, but the project list could not be refreshed. Reload the list instead of creating it again.")
            }
        }
    }

    init(appSupportRoot: URL = MokunAppPaths.applicationSupportRoot, defaults: UserDefaults = .standard) {
        self.appSupportRoot = appSupportRoot
        self.defaults = defaults
        let snapshot = Self.readIndexSnapshot(under: appSupportRoot)
        apply(snapshot?.projects ?? [], designFolders: snapshot?.designFolders ?? [])
        // The index's activeProjectId is where builds before 2026-09-30 kept it.
        activeProjectId = defaults.string(forKey: MokunDefaultsKey.activeChatProjectId) ?? snapshot?.activeProjectId
    }

    /// The Chat tab's project. Never a design project: the Design tab remembers
    /// its own (`DesignTabStore.openProjectId`), so leaving Design returns here.
    /// An id an older build stored for a design project falls back like a missing one.
    var activeProject: ChatProject? {
        chatTabProjects.first { $0.id == activeProjectId }
            ?? projects.first(where: \.isSharedChatSpace)
            ?? chatTabProjects.first
            ?? projects.first
    }

    /// Every record but the designs, which live in the Design tab, and the archived projects. Chat-tab
    /// lists (sidebar, Projects page, memory links) read this, never `projects`.
    var chatTabProjects: [ChatProject] { projects.filter { $0.design == nil && !$0.isArchived } }

    /// Every chat project the runtime lists, archived ones too: the sidebar tree drops their chats itself.
    var allChatProjects: [ChatProject] { projects.filter { $0.design == nil } }

    var activeProjectURL: URL? {
        activeProject?.rootURL
    }

    func project(with id: String?) -> ChatProject? {
        guard let id else { return nil }
        return projects.first { $0.id == id }
    }

    /// The folder the chat runtime is launched in. Works before any runtime is up.
    func ensureActiveProjectRoot() throws -> URL {
        guard let activeProject else {
            return try MokunAppPaths.ensureChatWorkspace(under: appSupportRoot)
        }
        try fm.createDirectory(at: activeProject.rootURL, withIntermediateDirectories: true)
        return activeProject.rootURL
    }

    /// Client-local choice (like Tauri's), not project data. A design project's
    /// folder is prepared for its runtime but never becomes the Chat tab's project.
    func setActiveProject(_ project: ChatProject) throws {
        guard projects.contains(where: { $0.id == project.id }) else { return }
        try fm.createDirectory(at: project.rootURL, withIntermediateDirectories: true)
        guard project.design == nil else { return }
        activeProjectId = project.id
        defaults.set(project.id, forKey: MokunDefaultsKey.activeChatProjectId)
    }

    /// Pull the runtime's current records (after our own writes, agent manifest
    /// edits, or another client's change).
    func refresh() async {
        guard let api = runtimeAPI else { return }
        do {
            let index = try await api.listChatProjectIndex()
            apply(index.projects, designFolders: index.designFolders)
        } catch {
            NSLog("[ChatProjectStore] refresh failed: %@", String(describing: error))
        }
    }

    // MARK: - Mutations (all through the runtime)

    func createProject(
        name: String,
        summary: String = "",
        icon: String? = nil,
        color: String? = nil,
        design: ChatProjectDesign? = nil,
        brief: String? = nil,
        select: Bool = true
    ) async throws -> ChatProject {
        let api = try requireAPI()
        let id = try await api.createChatProject(
            name: name.trimmingCharacters(in: .whitespacesAndNewlines),
            summary: summary.trimmingCharacters(in: .whitespacesAndNewlines),
            icon: icon,
            color: color,
            design: design,
            brief: brief
        )
        // The project exists on the runtime from here on; a failed read must not read as a failed create.
        do {
            try await reload(from: api)
        } catch {
            do { try await reload(from: api) } catch { throw StoreError.createdButNotListed }
        }
        guard let project = project(with: id) else { throw StoreError.projectMissing }
        if select { try setActiveProject(project) }
        return project
    }

    /// Copies the project (its conversations stay with the original) and returns the copy.
    func duplicateProject(_ project: ChatProject) async throws -> ChatProject {
        let api = try requireAPI()
        let id = try await api.duplicateChatProject(id: project.id)
        try await reload(from: api)
        guard let copy = self.project(with: id) else { throw StoreError.projectMissing }
        return copy
    }

    /// An explicit design-system or template change: the runtime rewrites DESIGN.md
    /// for a new system (a library one becomes the project's own copy).
    func updateDesign(_ project: ChatProject, _ design: ChatProjectDesign) async throws {
        try await update(project, ["design": design.updateWireValue])
    }

    /// The design system every chat of a plain project follows; nil clears it. The
    /// runtime writes (or removes) the project's `DESIGN.md` and `design-system/`.
    func updateDesignSystem(_ project: ChatProject, id: String?) async throws {
        try await update(project, ["designSystem": id as Any? ?? NSNull()])
    }

    /// Writes only the fields given: a manifest edit an agent made to another one is never overwritten.
    func updateDetails(
        _ project: ChatProject, name: String? = nil, summary: String? = nil, instructions: String? = nil
    ) async throws {
        var fields: [String: Any] = [:]
        if let name { fields["name"] = name }
        if let summary { fields["summary"] = summary }
        if let instructions { fields["instructions"] = instructions }
        guard !fields.isEmpty else { return }
        try await update(project, fields)
    }

    /// Pass nil to leave a dimension unchanged.
    func updateAppearance(_ project: ChatProject, icon: String? = nil, color: String? = nil) async throws {
        var fields: [String: Any] = [:]
        if let icon { fields["icon"] = icon }
        if let color { fields["color"] = color }
        guard !fields.isEmpty else { return }
        try await update(project, fields)
    }

    /// The sidebar's new project order, every project's id. The list changes at once; a refusal puts it back
    /// and throws the runtime's text.
    func reorderProjects(ids: [String]) async throws {
        let api = try requireAPI()
        let before = projects
        projects = Self.placing(ids, in: projects)
        do {
            try await api.reorderChatProjects(ids: ids)
        } catch {
            projects = before
            throw error
        }
        await refresh()
    }

    /// The named projects first in that order, the rest after them as they were (the runtime's rule).
    nonisolated static func placing(_ ids: [String], in projects: [ChatProject]) -> [ChatProject] {
        var rank: [String: Int] = [:]
        for (index, id) in ids.enumerated() where rank[id] == nil { rank[id] = index }
        let placed = projects.filter { rank[$0.id] != nil }.sorted { rank[$0.id] ?? 0 < rank[$1.id] ?? 0 }
        return placed + projects.filter { rank[$0.id] == nil }
    }

    func togglePinned(_ project: ChatProject) async throws {
        try await update(project, ["pinned": !project.isPinned])
    }

    func addDocument(to project: ChatProject, sourceURL: URL) async throws {
        let api = try requireAPI()
        try await api.attachChatProjectDocument(id: project.id, path: sourceURL.path)
        try await reload(from: api)
    }

    func removeDocument(_ document: ChatProjectDocument, from project: ChatProject) async throws {
        let api = try requireAPI()
        try await api.removeChatProjectDocument(id: project.id, storedPath: document.storedPath)
        try await reload(from: api)
    }

    func addReadOnlyPath(to project: ChatProject, url: URL) async throws {
        let api = try requireAPI()
        try await api.attachChatProjectReadOnlyPath(id: project.id, path: url.standardizedFileURL.path)
        try await reload(from: api)
    }

    func removeReadOnlyPath(_ entry: ChatProjectReadOnlyPath, from project: ChatProject) async throws {
        let current = self.project(with: project.id) ?? project
        let remaining = current.readOnlyPaths.filter { $0.id != entry.id }
        try await update(project, ["readOnlyPaths": remaining.map(\.wireValue)])
    }

    /// The runtime normalizes (no self, no shared chat space, de-dup, cap).
    func setMemoryLinks(_ project: ChatProject, linkIds: [String]) async throws {
        try await update(project, ["memoryLinks": linkIds])
    }

    func toggleMemoryLink(_ project: ChatProject, linkedProjectId: String) async throws {
        guard linkedProjectId != project.id, linkedProjectId != ChatProject.sharedChatId else { return }
        var links = project.memoryLinkIds
        if let index = links.firstIndex(of: linkedProjectId) {
            links.remove(at: index)
        } else {
            links.append(linkedProjectId)
        }
        try await setMemoryLinks(project, linkIds: links)
    }

    /// The user opened `projectId`: the runtime stamps its `lastViewedAt` (the
    /// order of "recent" lists). Shown at once; a runtime without the call
    /// (older build) or a failed call leaves the order as it was — never throws.
    func markViewed(_ projectId: String) async {
        if let index = projects.firstIndex(where: { $0.id == projectId }) {
            projects[index].lastViewedAt = Date().timeIntervalSince1970 * 1000
        }
        guard let api = runtimeAPI else { return }
        do {
            try await api.markChatProjectViewed(id: projectId)
            try await reload(from: api)
        } catch {
            NSLog("[ChatProjectStore] markViewed failed: %@", String(describing: error))
        }
    }

    /// Recovery: the runtime rebuilds the index from the project manifests.
    func rebuildIndex() async throws -> Int {
        let api = try requireAPI()
        let count = try await api.rebuildChatProjectIndex()
        try await reload(from: api)
        return count
    }

    enum DeleteProjectError: LocalizedError {
        case lastProject, sharedChatSpace, unavailable, rejected, staleProject, inProgress

        var errorDescription: String? {
            switch self {
            case .lastProject: return String(localized: "Cannot delete the only remaining project.")
            case .sharedChatSpace: return String(localized: "Mokun Chat cannot be deleted — it is the shared chat space.")
            case .unavailable: return String(localized: "Start the runtime before deleting a project.")
            case .rejected: return String(localized: "Project cleanup was not confirmed. The project remains available for retry.")
            case .staleProject: return String(localized: "The project changed. Refresh the project list before deleting it.")
            case .inProgress: return String(localized: "This project is already being deleted.")
            }
        }
    }

    /// Returns whether this was still the active project when cleanup finished.
    /// The runtime removes the data, the index entry and memory links to it.
    @discardableResult
    func deleteProject(_ project: ChatProject) async throws -> Bool {
        guard !project.isSharedChatSpace else { throw DeleteProjectError.sharedChatSpace }
        guard projects.count > 1 else { throw DeleteProjectError.lastProject }
        guard projects.contains(where: { $0.id == project.id && $0.rootPath == project.rootPath }) else {
            throw DeleteProjectError.staleProject
        }
        guard !deletingProjectIds.contains(project.id) else { throw DeleteProjectError.inProgress }
        guard let api = runtimeAPI else { throw DeleteProjectError.unavailable }
        deletingProjectIds.insert(project.id)
        defer { deletingProjectIds.remove(project.id) }
        guard try await api.deleteProject(
            projectId: project.id, workspaceRoot: project.rootPath
        ) else { throw DeleteProjectError.rejected }

        // Checked after the await: a different project may have become active meanwhile.
        let wasActive = activeProjectId == project.id
        try await reload(from: api)
        if wasActive, let fallback = activeProject {
            try? setActiveProject(fallback)
        }
        return wasActive
    }

    // MARK: - Internals

    func requireAPI() throws -> any ChatProjectAdministering {
        guard let api = runtimeAPI else { throw StoreError.runtimeUnavailable }
        return api
    }

    func update(_ project: ChatProject, _ fields: [String: Any]) async throws {
        let api = try requireAPI()
        try await api.updateChatProject(id: project.id, fields: fields)
        try await reload(from: api)
    }

    func reload(from api: any ChatProjectAdministering) async throws {
        let index = try await api.listChatProjectIndex()
        apply(index.projects, designFolders: index.designFolders)
    }

    /// The shared chat space always resolves to this Mac's Chat Workspace, and
    /// exists in the list even before the runtime first wrote it.
    private func apply(_ records: [ChatProject], designFolders folders: [DesignFolder]) {
        designFolders = folders
        // The runtime lists in display order; the launch snapshot (the index file) says it in `order` only.
        let listed = records.contains { $0.order != nil }
            ? records.enumerated().sorted { ($0.element.order ?? .max, $0.offset) < ($1.element.order ?? .max, $1.offset) }.map(\.element)
            : records
        let localChatWorkspace = MokunAppPaths.chatWorkspaceURL(under: appSupportRoot).path
        var next = listed.map { record -> ChatProject in
            guard record.isSharedChatSpace, record.rootPath != localChatWorkspace else { return record }
            var corrected = record
            corrected.rootPath = localChatWorkspace
            return corrected
        }
        if !next.contains(where: \.isSharedChatSpace) {
            next.append(.sharedChatPlaceholder(rootPath: localChatWorkspace))
        }
        projects = next
    }

    private struct IndexSnapshot: Decodable {
        var activeProjectId: String?
        var projects: [ChatProject]
        var designFolders: [DesignFolder]

        /// One undecodable entry must not hide every other project.
        private struct Lossy: Decodable {
            let project: ChatProject?
            init(from decoder: Decoder) throws { project = try? ChatProject(from: decoder) }
        }

        private enum CodingKeys: String, CodingKey { case activeProjectId, projects, designFolders }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            activeProjectId = try c.decodeIfPresent(String.self, forKey: .activeProjectId)
            projects = try c.decode([Lossy].self, forKey: .projects).compactMap(\.project)
            designFolders = ((try? c.decodeIfPresent([DesignFolder.Lossy].self, forKey: .designFolders)) ?? [])
                .compactMap(\.folder)
        }
    }

    /// Launch-time read of the runtime-owned index. Never written from here; an
    /// unreadable index reads as empty and the runtime repairs it on start.
    private static func readIndexSnapshot(under appSupportRoot: URL) -> IndexSnapshot? {
        let url = appSupportRoot
            .appendingPathComponent("Chat Projects", isDirectory: true)
            .appendingPathComponent("index.json")
        guard let data = try? Data(contentsOf: url) else { return nil }
        do {
            return try JSONDecoder().decode(IndexSnapshot.self, from: data)
        } catch {
            NSLog("[ChatProjectStore] index unreadable at launch: %@", String(describing: error))
            return nil
        }
    }
}
