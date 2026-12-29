// DesignTabStore+Library.swift
// The start page's library (Projects / Design systems / Templates): project
// order and layout, covers, design-system preview and removal, and switching
// an open design's system or template. Each change goes to its runtime owner.
// Importing a design system: `DesignTabStore+Import.swift`.

import AppKit
import Foundation

/// The Projects tab as cards with covers or as a compact list.
enum DesignProjectLayout: String, CaseIterable, Identifiable {
    case grid, list

    var id: String { rawValue }
    var systemImage: String { self == .grid ? "square.grid.2x2" : "list.bullet" }
    var help: String { self == .grid ? String(localized: "Show designs as cards") : String(localized: "Show designs as a list") }
}

/// The Projects tab's order; starred designs always come first.
enum DesignProjectSort: String, CaseIterable, Identifiable {
    case lastViewed, lastEdited, name

    var id: String { rawValue }

    var label: String {
        switch self {
        case .lastViewed: return String(localized: "Last viewed")
        case .lastEdited: return String(localized: "Last edited")
        case .name: return String(localized: "Name", comment: "Sort order: by name")
        }
    }
}

extension DesignTabStore {

    // MARK: Projects

    /// Chat projects whose record carries a design fact, pinned then recent.
    static func designProjects(_ projects: [ChatProject]) -> [ChatProject] {
        ChatProject.pinnedThenRecent(projects.filter { $0.design != nil })
    }

    /// "Open in Design" for a page the open design already holds is that page: show it and ask nothing.
    func showOwnPage() {
        guard designTab, case .chatPage(let sessionId, let ref)? = openInDesignRequest?.source,
              let page = allPages.first(where: { $0.sessionId == sessionId && $0.ref == ref }) else { return }
        openInDesignRequest = nil
        isBoardOpen = false
        selectPage(page.id)
    }

    /// When a design was last opened (ms epoch): the runtime's `lastViewedAt`, else this Mac's stamp from before the runtime kept one.
    static func viewedAt(_ project: ChatProject, legacy: [String: Double]) -> Double? {
        project.lastViewedAt ?? legacy[project.id].map { $0 * 1_000 }
    }

    /// When a design was last opened, else last edited, in milliseconds: the
    /// record's `updatedAt` is epoch SECONDS (`chat-project-index.ts`), the
    /// runtime's `lastViewedAt` milliseconds — one unit before they compare.
    static func lastViewedSortKey(_ project: ChatProject, legacy: [String: Double]) -> Double {
        viewedAt(project, legacy: legacy) ?? project.updatedAt * 1_000
    }

    /// Starred first, then by `sort`. Last viewed falls back to last edited for
    /// designs never opened.
    static func sorted(_ projects: [ChatProject], by sort: DesignProjectSort, legacyViewed: [String: Double] = [:]) -> [ChatProject] {
        projects.sorted { left, right in
            if left.isPinned != right.isPinned { return left.isPinned }
            switch sort {
            case .lastViewed:
                let l = lastViewedSortKey(left, legacy: legacyViewed)
                let r = lastViewedSortKey(right, legacy: legacyViewed)
                if l != r { return l > r }
                return left.updatedAt > right.updatedAt
            case .lastEdited:
                return left.updatedAt > right.updatedAt
            case .name:
                return left.name.localizedStandardCompare(right.name) == .orderedAscending
            }
        }
    }

    /// Retires this Mac's old stamps for designs the runtime now stamps (or
    /// that are gone); the defaults key goes with the last one.
    func retireLegacyLastViewed(_ projects: [ChatProject]) {
        guard !legacyLastViewed.isEmpty else { return }
        let known = Dictionary(projects.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let kept = legacyLastViewed.filter { id, _ in known[id].map { $0.lastViewedAt == nil } ?? false }
        guard kept.count != legacyLastViewed.count else { return }
        legacyLastViewed = kept
        if kept.isEmpty {
            defaults.removeObject(forKey: MokunDefaultsKey.designLastViewed)
        } else {
            defaults.set(kept, forKey: MokunDefaultsKey.designLastViewed)
        }
    }

    func setProjectLayout(_ layout: DesignProjectLayout) {
        projectLayout = layout
        defaults.set(layout.rawValue, forKey: MokunDefaultsKey.designProjectLayout)
    }

    func setProjectSort(_ sort: DesignProjectSort) {
        projectSort = sort
        defaults.set(sort.rawValue, forKey: MokunDefaultsKey.designProjectSort)
    }

    /// Star / unstar a design (the project record's `pinned`); a failure shows on the Projects tab.
    func toggleStar(_ project: ChatProject, projects: ChatProjectStore) {
        projectsError = nil
        Task { [weak self] in
            do {
                try await projects.togglePinned(project)
            } catch {
                self?.projectsError = DesignFailure.text(error)
            }
        }
    }

    // MARK: Search

    /// The overview's search: name or brief contains every word of the query (any script).
    static func matching(_ projects: [ChatProject], query: String) -> [ChatProject] {
        let words = query.split(whereSeparator: \.isWhitespace).map(String.init)
        guard !words.isEmpty else { return projects }
        return projects.filter { project in
            let haystack = "\(project.name) \(project.summary)"
            return words.allSatisfy { haystack.range(of: $0, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
        }
    }

    /// The picker's filter: title, summary or category contains every word (any script).
    static func matchingSystems(_ systems: [DesignSystemEntry], query: String) -> [DesignSystemEntry] {
        let words = query.split(whereSeparator: \.isWhitespace).map(String.init)
        guard !words.isEmpty else { return systems }
        return systems.filter { system in
            let haystack = "\(system.title) \(system.summary) \(system.category)"
            return words.allSatisfy { haystack.range(of: $0, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
        }
    }

    /// The Templates tab's filter: template or type title, or the template's description, holds every word (any script).
    static func matchingTemplates(_ templates: [DesignTemplateEntry], typeTitle: String, query: String) -> [DesignTemplateEntry] {
        let words = query.split(whereSeparator: \.isWhitespace).map(String.init)
        guard !words.isEmpty else { return templates }
        return templates.filter { template in
            let haystack = "\(template.title) \(template.description) \(typeTitle)"
            return words.allSatisfy { haystack.range(of: $0, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
        }
    }

    // MARK: Covers

    var covers: [String: NSImage] { catalogPreviews.covers }
    var coversAnswered: Set<String> { catalogPreviews.coversAnswered }

    /// A design's cover is due again when its record changed, or — for the
    /// project the runtime serves — when that folder's files changed.
    static func coverStamps(_ projects: [ChatProject], servedRoot: String?, filesRevision: Int) -> [(id: String, stamp: String)] {
        designProjects(projects).map { project in
            let isServed = isServing(workspaceRoot: servedRoot, projectRoot: project.rootPath)
            return (project.id, isServed ? "\(project.updatedAt):\(filesRevision)" : "\(project.updatedAt)")
        }
    }

    /// The runtime's folder is the project's folder or a chat folder inside it.
    nonisolated static func isServing(workspaceRoot: String?, projectRoot: String) -> Bool {
        guard let workspaceRoot else { return false }
        let served = URL(fileURLWithPath: workspaceRoot).standardizedFileURL.path
        let root = URL(fileURLWithPath: projectRoot).standardizedFileURL.path
        return served == root || served.hasPrefix(root + "/")
    }

    /// Covers render on request in the runtime (cached per page version there).
    func loadCovers(for projects: [ChatProject], servedRoot: String? = nil, filesRevision: Int = 0) {
        catalogPreviews.loadCovers(stamps: Self.coverStamps(projects, servedRoot: servedRoot, filesRevision: filesRevision))
    }

    // MARK: Design systems

    /// Removes an imported system from the library; projects using it keep their
    /// copy. The card leaves at once; the runtime's refusal puts it back. No
    /// preview reloads: removing a system changes no other card.
    func removeDesignSystem(id: String) async {
        guard let client else { return }
        importError = nil
        let removal = pack.removingSystem(id)
        let wasSelected = draft.designSystem == id
        pack = removal.pack
        draft.systemRemoved(id)
        do {
            try await client.removeDesignSystem(id: id)
        } catch {
            importError = DesignFailure.text(error)
            if let taken = removal.taken {
                pack = pack.restoringSystem(taken.entry, at: taken.index)
                if wasSelected, draft.designSystem == nil { draft.designSystem = id }
            }
        }
        await loadPack()
    }

    /// Renames an imported system. The card shows the new title at once; the
    /// runtime answers with the title it stored, and its refusal puts the old
    /// one back. The system's picture is drawn from its title, so the catalog
    /// reloads its previews.
    func renameDesignSystem(id: String, title: String) async {
        guard let client, let previous = pack.designSystems.first(where: { $0.id == id })?.title else { return }
        importError = nil
        pack = pack.renamingSystem(id, to: title)
        do {
            let stored = try await client.renameDesignSystem(id: id, title: title)
            pack = pack.renamingSystem(id, to: stored)
        } catch {
            importError = DesignFailure.text(error)
            pack = pack.renamingSystem(id, to: previous)
        }
        if systemPreview?.id == id { systemPreview = nil }
        await reloadCatalog()
        await loadSystemPreview(draft.designSystem)
    }

    /// The catalog changed (an import): its previews load again.
    func reloadCatalog() async {
        await loadPack()
        catalogPreviews.drawTemplates(in: draft.selectedDesignSystem(in: pack))
        catalogPreviews.catalogChanged()
    }

    /// Loads the preview of `id` (nil clears it); a stale answer never replaces a newer pick.
    func loadSystemPreview(_ id: String?) async {
        guard let id, let client else {
            systemPreview = nil
            return
        }
        if systemPreview?.id == id { return }
        let preview = try? await client.designSystemPreview(id: id)
        guard !Task.isCancelled else { return }
        systemPreview = preview
    }

    /// Switches an open project's design system or template (the user's explicit
    /// "use this one"); a failure shows in the preview bar while that design is open.
    func switchDesign(_ project: ChatProject, designSystem: String?, template: String?, projects: ChatProjectStore) {
        previewError = nil
        Task { [weak self] in
            guard let failure = await self?.applyDesign(project, designSystem: designSystem, template: template, projects: projects),
                  self?.openProjectId == project.id else { return }
            self?.previewError = failure
        }
    }

    /// The reason the project's design could not change, nil when it did.
    private func applyDesign(
        _ project: ChatProject, designSystem: String?, template: String?, projects: ChatProjectStore
    ) async -> String? {
        guard let current = project.design else { return nil }
        let next = ChatProjectDesign(
            outputType: current.outputType,
            template: template ?? current.template,
            designSystem: designSystem
        )
        do {
            try await projects.updateDesign(project, next)
            return nil
        } catch {
            return DesignFailure.text(error)
        }
    }

    // MARK: Start with context

    /// What "Start with context" reports sits in one place, `contextError`, and
    /// only while the design it was started for is still open.
    private func reportContext(_ message: String?, for projectId: String) {
        guard openProjectId == projectId else { return }
        contextError = message
    }

    /// "Figma": the `.fig` file becomes a library design system (the runtime
    /// parses it on this Mac), and this design switches to it.
    func useFigmaFile(_ url: URL, for project: ChatProject, projects: ChatProjectStore) async {
        contextError = nil
        guard let id = await importDesignSystem(from: url) else {
            reportContext(importError, for: project.id)
            importError = nil
            return
        }
        let failure = await applyDesign(project, designSystem: id, template: nil, projects: projects)
        reportContext(failure, for: project.id)
    }

    /// "Link a repository or website": the runtime fetches a GitHub repository
    /// (`fetchDesignSource`, shallow, with the user's own git credentials) or
    /// captures any other https address once; again = refresh. The result
    /// becomes a folder this design may read. True when it was added; the
    /// reason otherwise sits in `contextError`.
    func addSourceLink(_ text: String, to project: ChatProject, projects: ChatProjectStore) async -> Bool {
        guard let client, !isFetchingSource else { return false }
        guard let link = DesignSourceLink.classify(text) else {
            contextError = DesignSourceLink.notALink(text)
            return false
        }
        var form = DesignSystemSetupForm()
        form.name = project.name
        switch link {
        case .repository(let url): form.githubUrls = [url]
        case .website(let url): form.websiteUrls = [url]
        }
        isFetchingSource = true
        contextError = nil
        defer { isFetchingSource = false }
        do {
            let paths: [String]
            do {
                paths = [try await client.fetchDesignSource(url: link.url)]
            } catch where APIError.isUnknownAction(error) {
                // A runtime before `fetchDesignSource` fetches through the setup step.
                let prepared = try await client.prepareDesignSystemSetup(form)
                guard !prepared.readOnlyPaths.isEmpty else {
                    reportContext(prepared.warnings.first ?? String(localized: "The repository could not be fetched."), for: project.id)
                    return false
                }
                paths = prepared.readOnlyPaths
            }
            for path in paths {
                try await projects.addReadOnlyPath(to: project, url: URL(fileURLWithPath: path))
            }
            return true
        } catch {
            reportContext(
                APIError.isUnknownAction(error)
                    ? String(localized: "This version of the runtime cannot fetch repositories. Clone it and add the folder as a codebase.")
                    : DesignFailure.text(error),
                for: project.id
            )
            return false
        }
    }

    /// A codebase folder for the design to read; a failure shows with the other context errors.
    func addCodebaseFolder(_ url: URL, to project: ChatProject, projects: ChatProjectStore) async {
        contextError = nil
        do {
            try await projects.addReadOnlyPath(to: project, url: url)
        } catch {
            reportContext(String(localized: "Could not add the folder — \(DesignFailure.text(error))"), for: project.id)
        }
    }
}

extension DesignPack {
    /// The pack without system `id`, and the entry with its position so a
    /// refused removal can put it back.
    func removingSystem(_ id: String) -> (pack: DesignPack, taken: (entry: DesignSystemEntry, index: Int)?) {
        guard let index = designSystems.firstIndex(where: { $0.id == id }) else { return (self, nil) }
        var next = self
        let entry = next.designSystems.remove(at: index)
        return (next, (entry, index))
    }

    func renamingSystem(_ id: String, to title: String) -> DesignPack {
        guard let index = designSystems.firstIndex(where: { $0.id == id }) else { return self }
        var next = self
        next.designSystems[index].title = title
        return next
    }

    func restoringSystem(_ entry: DesignSystemEntry, at index: Int) -> DesignPack {
        guard !designSystems.contains(where: { $0.id == entry.id }) else { return self }
        var next = self
        next.designSystems.insert(entry, at: min(index, next.designSystems.count))
        return next
    }
}
