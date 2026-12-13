import MokunGUIKit
import Foundation
import Observation

/// What the clean-up of older copies (`mergeChatLibraryCopies`) said per project, kept for the app run: it runs
/// once per project, and the line about copies that differ must still be there when the list is opened again.
@MainActor
final class LibraryMergeLedger {
    static let shared = LibraryMergeLedger()

    private var differing: [String: Int] = [:]
    private var running: Set<String> = []

    func needsMerge(_ projectKey: String) -> Bool {
        differing[projectKey] == nil && !running.contains(projectKey)
    }

    func begin(_ projectKey: String) { running.insert(projectKey) }

    /// `differing` nil: the call failed and the project is asked again at the next load.
    func finish(_ projectKey: String, differing count: Int?) {
        running.remove(projectKey)
        if let count { differing[projectKey] = count }
    }

    func differingCount(for projectKeys: [String]) -> Int {
        projectKeys.reduce(0) { $0 + (differing[$1] ?? 0) }
    }
}

/// The files lists' state: the runtime's project-wide listing (`listProjectArtifacts`) for one chat project or
/// every project, the filters and search the user chose, Keep and Delete, and the one-time clean-up of older
/// copies. Owned by the page; reloads when the project, scope, disk revision or connection changes.
@MainActor
@Observable
final class ProjectLibraryStore {
    struct Trigger: Equatable {
        var projectId: String?
        var scope: ProjectArtifactScope
        var filesRevision: Int
        var isConnected: Bool
    }

    var scope: ProjectArtifactScope = .project
    var kind: ProjectFilesFilter = .all
    /// nil = every type.
    var category: LibraryCategory?
    /// Only the files this chat made (the chat Overview's link to its kept files).
    var sessionFilter: String?
    /// The all-projects page shows the files of this project only (nil = every project).
    var projectFilter: String? {
        didSet { if oldValue != projectFilter { projectFilterChanged() } }
    }
    var query = ""
    private(set) var listing: ProjectArtifactsListing?
    private(set) var isLoading = false
    private(set) var lastError: String?
    /// Copies of older keeps that differ from their chat's version and were left as they are.
    private(set) var differingCopies = 0
    /// Ref of a keep / delete in flight (disables the actions).
    private(set) var pendingActionRef: String?
    /// Files are being copied into the project (one runtime call each, in turn).
    private(set) var isAdding = false
    /// The recently-deleted store of the open project, or on the all-projects page of the selected one; newest
    /// first (the runtime owns retention).
    private(set) var deleted: [DeletedProjectFile] = []
    /// The list shows `deleted` instead of the files.
    var showsDeleted = false
    /// Where the last delete put its entry (`deletedId`), for the "Undo" that follows it.
    private(set) var lastDeletedId: String?

    @ObservationIgnored private weak var provider: ProjectArtifactsProviding?
    @ObservationIgnored private var trigger: Trigger?
    @ObservationIgnored private var reloadTask: Task<Void, Never>?
    @ObservationIgnored private var deletedTask: Task<Void, Never>?
    @ObservationIgnored private let ledger: LibraryMergeLedger

    init(scope: ProjectArtifactScope = .project, ledger: LibraryMergeLedger = .shared) {
        self.scope = scope
        self.ledger = ledger
    }

    /// Entries for the current scope only (a late answer for the other scope never shows).
    var entries: [ProjectArtifactEntry] {
        guard let listing, listing.scope == scope, listing.requestedProjectId == trigger?.projectId else { return [] }
        return listing.entries
    }

    /// The entries before the kind and type filters: what the chips count.
    var scopedEntries: [ProjectArtifactEntry] {
        guard let projectFilter else { return chatScopedEntries }
        return chatScopedEntries.filter { $0.projectId == projectFilter }
    }

    private var chatScopedEntries: [ProjectArtifactEntry] {
        guard let sessionFilter else { return entries }
        return entries.filter { $0.sessionId == sessionFilter }
    }

    /// The project chips of the all-projects page; their counts ignore the project, kind and type filters.
    var projectChips: [LibraryCatalog.ProjectFileCount] {
        guard scope == .all else { return [] }
        return LibraryCatalog.projectChips(chatScopedEntries, projects: listing?.projects ?? [], selected: projectFilter)
    }

    var counts: LibraryCatalog.Counts { LibraryCatalog.counts(scopedEntries) }

    var visibleEntries: [ProjectArtifactEntry] {
        let listing = listing
        return LibraryCatalog.filter(
            entries, kind: kind, category: category, sessionId: sessionFilter, projectId: projectFilter, query: query
        ) { listing?.projectName($0) }
    }

    func projectName(_ id: String) -> String? { listing?.projectName(id) }

    func update(_ next: Trigger, provider: ProjectArtifactsProviding) {
        self.provider = provider
        guard next != trigger else { return }
        let previous = trigger
        trigger = next
        guard next.isConnected else {
            cancelPendingWork()
            return
        }
        // A disk change re-lists quietly; another project or scope shows the loading state.
        let quiet = previous?.projectId == next.projectId && previous?.scope == next.scope && listing != nil
        reload(quiet: quiet)
    }

    /// `quiet`: a disk change or an action re-lists in the background, debounced
    /// (a run writing files bumps the revision often); otherwise at once with the loading state.
    func reload(quiet: Bool = false) {
        guard let trigger, let provider else { return }
        reloadTask?.cancel()
        if !quiet { isLoading = true }
        reloadTask = Task { [weak self] in
            if quiet {
                try? await Task.sleep(for: .milliseconds(300))
                guard !Task.isCancelled else { return }
            }
            do {
                let listing = try await provider.listProjectArtifacts(projectId: trigger.projectId, scope: trigger.scope)
                guard !Task.isCancelled, self?.trigger == trigger else { return }
                self?.listing = listing
                // A selected project the listing no longer has would hide every file with no chip to clear it.
                if let selected = self?.projectFilter, !listing.projects.contains(where: { $0.id == selected }) {
                    self?.projectFilter = nil
                }
                await self?.loadDeleted(trigger: trigger, provider: provider)
                self?.lastError = nil
                self?.isLoading = false
                await self?.tidyUp(listing, trigger: trigger, provider: provider)
            } catch {
                guard !Task.isCancelled, self?.trigger == trigger else { return }
                self?.lastError = error.localizedDescription
            }
            self?.isLoading = false
        }
    }

    /// The project whose recently-deleted store the list addresses: the open project, or on the all-projects
    /// page the selected one (none without a selection).
    private var deletedProjectId: String? { trigger?.scope == .all ? projectFilter : trigger?.projectId }

    /// The deleted entries of a single project. A failure keeps what was listed.
    private func loadDeleted(trigger: Trigger, provider: ProjectArtifactsProviding) async {
        guard let projectId = deletedProjectId else {
            deleted = []
            if trigger.scope == .all { showsDeleted = false }
            return
        }
        guard let entries = try? await provider.listDeletedProjectFiles(projectId: projectId),
              !Task.isCancelled, self.trigger == trigger, deletedProjectId == projectId else { return }
        deleted = entries
        if entries.isEmpty { showsDeleted = false }
    }

    /// Another project chip: the old project's deleted entries go, the new one's load — no re-list.
    private func projectFilterChanged() {
        deletedTask?.cancel()
        deleted = []
        showsDeleted = false
        guard let trigger, trigger.scope == .all, let provider else { return }
        deletedTask = Task { [weak self] in await self?.loadDeleted(trigger: trigger, provider: provider) }
    }

    func cancelPendingWork() {
        reloadTask?.cancel()
        reloadTask = nil
        deletedTask?.cancel()
        deletedTask = nil
        isLoading = false
    }

    // MARK: - Older copies

    private static func ledgerKey(_ projectId: String?) -> String { projectId ?? "" }

    private func projectKeys(of listing: ProjectArtifactsListing, trigger: Trigger) -> [String] {
        trigger.scope == .all ? listing.projects.map(\.id) : [Self.ledgerKey(trigger.projectId)]
    }

    /// Merges the identical chat / project copies of earlier keeps once per project and run; the pairs that
    /// differ stay as two entries and are counted for the line above the list.
    private func tidyUp(_ listing: ProjectArtifactsListing, trigger: Trigger, provider: ProjectArtifactsProviding) async {
        let keys = projectKeys(of: listing, trigger: trigger)
        var merged = 0
        for key in keys where ledger.needsMerge(key) {
            ledger.begin(key)
            do {
                let result = try await provider.mergeChatLibraryCopies(projectId: key.isEmpty ? nil : key)
                ledger.finish(key, differing: result.differing)
                merged += result.merged
            } catch {
                // A chat of a pair is generating, or the runtime is gone: the project is asked again at the next load.
                ledger.finish(key, differing: nil)
            }
        }
        guard !Task.isCancelled, self.trigger == trigger else { return }
        differingCopies = ledger.differingCount(for: keys)
        if merged > 0 { reload(quiet: true) }
    }

    // MARK: - Keep and delete

    /// Moves the chat's file into the project. The row turns into the kept entry at once and stays so after the
    /// next listing. Returns a user-facing error, nil on success.
    func keep(_ entry: ProjectArtifactEntry) async -> String? {
        guard let sessionId = entry.sessionId, !entry.isKept, entry.inspectorArtifact.canKeep else {
            return String(localized: "Only files a chat made can be saved to the project.")
        }
        return await perform(ref: entry.file.path) { provider in
            let keep = try await provider.keepChatFile(sessionId: sessionId, path: entry.file.path)
            replace(entry, with: entry.kept(as: keep))
        }
    }

    /// Deletes the kept file's whole folder through a chat of its project; the row goes at once.
    func delete(_ entry: ProjectArtifactEntry, sessionId: String?) async -> String? {
        guard let sessionId, let unit = entry.inspectorArtifact.keptUnit else {
            return String(localized: "This file is not in a project Mokun can reach.")
        }
        return await perform(ref: unit) { provider in
            lastDeletedId = try await provider.deleteChatLibraryEntry(sessionId: sessionId, path: unit).deletedId
            removeUnit(unit, of: entry.projectId)
        }
    }

    /// Copies the files and folders into the project's files, one runtime call each in turn; what the runtime
    /// refuses (size, count, a path inside the project) is collected per file. The list re-reads afterwards.
    func add(_ urls: [URL], toProject projectId: String) async -> LibraryAddOutcome {
        guard !isAdding, let provider else { return LibraryAddOutcome() }
        isAdding = true
        defer { isAdding = false }
        var outcome = LibraryAddOutcome()
        for url in urls {
            let accessed = url.startAccessingSecurityScopedResource()
            defer { if accessed { url.stopAccessingSecurityScopedResource() } }
            do {
                _ = try await provider.addChatProjectLibraryFile(projectId: projectId, path: url.standardizedFileURL.path)
                outcome.addedCount += 1
            } catch APIError.serverError(let message) {
                outcome.refusals.append(.init(name: url.lastPathComponent, reason: message))
            } catch {
                outcome.refusals.append(.init(name: url.lastPathComponent, reason: error.localizedDescription))
            }
        }
        if outcome.addedCount > 0 { reload(quiet: true) }
        return outcome
    }

    func replace(_ entry: ProjectArtifactEntry, with kept: ProjectArtifactEntry) {
        guard let listing else { return }
        self.listing = listing.replacing(listing.entries.map { $0.id == entry.id ? kept : $0 })
    }

    func removeUnit(_ unit: String, of projectId: String) {
        guard let listing else { return }
        self.listing = listing.replacing(listing.entries.filter {
            !($0.projectId == projectId && ($0.file.path == unit || $0.file.path.hasPrefix(unit + "/")))
        })
    }

    func perform(
        ref: String,
        _ action: @MainActor (ProjectArtifactsProviding) async throws -> Void
    ) async -> String? {
        guard pendingActionRef == nil else { return String(localized: "Another change to the files is still running.") }
        guard let provider else { return String(localized: "Mokun is not connected.") }
        pendingActionRef = ref
        defer { pendingActionRef = nil }
        do {
            try await action(provider)
            reload(quiet: true)
            return nil
        } catch APIError.serverError(let message) {
            return message
        } catch {
            return error.localizedDescription
        }
    }
}

/// What `restore` reports: the runtime's refusal, or the name the file has again (`renamed`: its old one was taken).
struct LibraryRestoreOutcome: Equatable {
    var error: String?
    var restoredName: String?
    var renamed = false
}

/// The two states of a project's files the runtime owns (In context, Recently deleted) as the files list acts on them.
/// Every change is one runtime call; the row follows at once and the list re-reads afterwards.
extension ProjectLibraryStore {
    /// The files every chat of the project knows, newest first — what Knowledge › Sources lists, from the same
    /// listing as the Files tab.
    var contextEntries: [ProjectArtifactEntry] {
        entries.filter(\.isInContext).sorted { $0.file.modifiedAt > $1.file.modifiedAt }
    }

    /// Marks a kept file In context, or takes it out. Returns a user-facing error, nil on success.
    func setInContext(_ entry: ProjectArtifactEntry, _ value: Bool) async -> String? {
        guard entry.isKept else { return String(localized: "Save the file to the project first.") }
        return await perform(ref: entry.file.path) { provider in
            try await provider.setChatProjectFileInContext(projectId: entry.projectId, ref: entry.file.path, inContext: value)
            replace(entry, with: entry.settingInContext(value))
        }
    }

    /// A file still in its chat: keep it, then mark it In context — in that order, as one action. When the second
    /// step is refused the file stays kept and the runtime's reason is returned.
    func keepAndAddToContext(_ entry: ProjectArtifactEntry) async -> String? {
        guard let sessionId = entry.sessionId, entry.file.isFromChat, entry.inspectorArtifact.canKeep else {
            return String(localized: "Only files a chat made can be saved to the project.")
        }
        return await perform(ref: entry.file.path) { provider in
            let keep = try await provider.keepChatFile(sessionId: sessionId, path: entry.file.path)
            let kept = entry.kept(as: keep)
            replace(entry, with: kept)
            try await provider.setChatProjectFileInContext(projectId: entry.projectId, ref: keep.path, inContext: true)
            replace(kept, with: kept.settingInContext(true))
        }
    }

    /// Takes the file out of context. A kept file stays in the project; an older `documents/` copy is removed
    /// with its row (the runtime deletes the copy of the file it made, never the original).
    func removeFromContext(_ entry: ProjectArtifactEntry) async -> String? {
        guard entry.isDocument else { return await setInContext(entry, false) }
        return await perform(ref: entry.file.path) { provider in
            try await provider.takeChatProjectDocumentOutOfContext(projectId: entry.projectId, storedPath: entry.file.path)
            guard let listing else { return }
            self.listing = listing.replacing(listing.entries.filter { $0.id != entry.id })
        }
    }

    // MARK: Recently deleted

    /// Puts the entry back at its old name (or a new one when that is taken). The files list re-reads.
    func restore(_ file: DeletedProjectFile) async -> LibraryRestoreOutcome {
        guard let projectId = deletedProjectId else { return LibraryRestoreOutcome(error: String(localized: "Mokun is not connected.")) }
        return await restore(id: file.id, projectId: projectId)
    }

    /// The "Undo" after a delete: restores by the `deletedId` the delete answered.
    func undoDelete(deletedId: String, projectId: String) async -> LibraryRestoreOutcome {
        await restore(id: deletedId, projectId: projectId)
    }

    private func restore(id: String, projectId: String) async -> LibraryRestoreOutcome {
        var outcome = LibraryRestoreOutcome()
        outcome.error = await perform(ref: id) { provider in
            let restored = try await provider.restoreDeletedProjectFile(projectId: projectId, id: id)
            outcome.restoredName = restored.name
            outcome.renamed = restored.renamed
            deleted.removeAll { $0.id == id }
            if deleted.isEmpty { showsDeleted = false }
        }
        return outcome
    }

    /// Erases one deleted entry for good.
    func purge(_ file: DeletedProjectFile) async -> String? {
        guard let projectId = deletedProjectId else { return String(localized: "Mokun is not connected.") }
        return await perform(ref: file.id) { provider in
            try await provider.purgeDeletedProjectFile(projectId: projectId, id: file.id)
            deleted.removeAll { $0.id == file.id }
            if deleted.isEmpty { showsDeleted = false }
        }
    }
}
