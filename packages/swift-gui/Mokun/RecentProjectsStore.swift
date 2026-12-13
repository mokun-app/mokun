// Services/RecentProjectsStore.swift
// Persists a list of recently-opened project folders

import Foundation
import Observation

@MainActor
@Observable
final class RecentProjectsStore {

    struct RecentProject: Codable, Identifiable {
        let id: UUID
        let path: String
        let name: String        // last path component of the folder URL
        var lastOpened: Date
    }

    var projects: [RecentProject] = []
    /// Workspaces the person removed from the Code sidebar's list (client-side only; nothing is deleted),
    /// and the ones pinned to its top. Standardized paths.
    private(set) var forgotten: Set<String>
    private(set) var pinned: Set<String>
    /// The workspaces the person placed by hand, in their order (standardized paths). The ones not named here
    /// follow after them, newest first.
    private(set) var order: [String]

    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        forgotten = Set(defaults.stringArray(forKey: MokunDefaultsKey.codeWorkspacesForgotten) ?? [])
        pinned = Set(defaults.stringArray(forKey: MokunDefaultsKey.codeWorkspacesPinned) ?? [])
        order = defaults.stringArray(forKey: MokunDefaultsKey.codeWorkspacesOrder) ?? []
        load()
    }

    // MARK: - Public API

    func add(_ url: URL) {
        let path = url.path
        let name = url.lastPathComponent

        // A workspace opened once the list has an order of its own leads its group.
        let root = SessionListCatalog.standardizedRoot(path)
        if !order.isEmpty, !order.contains(root) {
            order.insert(root, at: 0)
            saveMarks()
        }

        // Refresh or insert
        if let idx = projects.firstIndex(where: { $0.path == path }) {
            projects[idx].lastOpened = Date()
        } else {
            let project = RecentProject(id: UUID(), path: path, name: name, lastOpened: Date())
            projects.insert(project, at: 0)
        }

        // Keep sorted by most-recently-opened
        projects.sort { $0.lastOpened > $1.lastOpened }

        // Opening a folder again brings it back to the list.
        if forgotten.remove(SessionListCatalog.standardizedRoot(path)) != nil { saveMarks() }
        save()
    }

    /// "Remove from list": the Code sidebar stops listing the workspace; its chats and files stay.
    func forget(path: String) {
        let root = SessionListCatalog.standardizedRoot(path)
        forgotten.insert(root)
        pinned.remove(root)
        order.removeAll { $0 == root }
        projects.removeAll { SessionListCatalog.standardizedRoot($0.path) == root }
        saveMarks()
        save()
    }

    func setPinned(_ path: String, _ isPinned: Bool) {
        let root = SessionListCatalog.standardizedRoot(path)
        if isPinned { pinned.insert(root) } else { pinned.remove(root) }
        saveMarks()
    }

    /// The sidebar's new workspace order: every workspace it lists, in that order.
    func setOrder(_ paths: [String]) {
        var seen = Set<String>()
        order = paths.map(SessionListCatalog.standardizedRoot).filter { seen.insert($0).inserted }
        saveMarks()
    }

    private func saveMarks() {
        defaults.set(order, forKey: MokunDefaultsKey.codeWorkspacesOrder)
        defaults.set(forgotten.sorted(), forKey: MokunDefaultsKey.codeWorkspacesForgotten)
        defaults.set(pinned.sorted(), forKey: MokunDefaultsKey.codeWorkspacesPinned)
    }

    func remove(path: String) {
        projects.removeAll { $0.path == path }
        save()
    }

    func remove(id: UUID) {
        projects.removeAll { $0.id == id }
        save()
    }

    // MARK: - Persistence

    private func load() {
        guard let data = defaults.data(forKey: MokunDefaultsKey.recentProjects),
              let decoded = try? JSONDecoder().decode([RecentProject].self, from: data) else {
            return
        }
        // Filter out paths that no longer exist on disk
        projects = decoded.filter { FileManager.default.fileExists(atPath: $0.path) }
    }

    private func save() {
        if let data = try? JSONEncoder().encode(projects) {
            defaults.set(data, forKey: MokunDefaultsKey.recentProjects)
        }
    }
}
