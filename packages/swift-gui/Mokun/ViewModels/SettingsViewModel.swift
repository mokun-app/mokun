import Foundation
import Observation

/// What the Settings load/save path asks of the runtime connection (`MokunAPIService` is its only
/// conformer); `projectScopeRoot` is the chat project the open panes speak for, or nil for the app-wide level.
@MainActor
protocol SettingsAPI: AnyObject {
    var projectScopeRoot: String? { get }
    func cachedSettings(forProjectRoot root: String?) -> AppSettings?
    func refreshSettingsCache(projectRoot: String?) async throws -> AppSettings
    func loadSettingsCached(force: Bool, projectRoot: String?) async -> (settings: AppSettings?, usedCache: Bool)
    func updateSettings(_ settings: AppSettings, replaceAllowedCommands: Bool, workspaceRoot: String?) async throws -> Bool
}

extension MokunAPIService: SettingsAPI {}

/// Owns Settings load/save and pane IPC (LSP / Companion / Shell / Knowledge / Models).
///
/// AGENTS.md: ViewModels own state; Views stay thin. Pane-specific UI chrome
/// stays in `SettingsView+*`; every `apiService` flight for these panes lives
/// here — do not add new IPC calls in the View extensions.
@MainActor
@Observable
final class SettingsViewModel {
    // MARK: - Core settings

    var settings: AppSettings?
    var isLoading = false
    var isSaving = false
    var errorMessage: String?
    var saveRevision: Int = 0

    // MARK: - Language Servers

    var languageServers: [LspServerStatus] = []
    var languageServersLoading = false
    var languageServerInstalling: String?
    var languageServerMessage: String?

    // MARK: - Backup

    var indexRebuilding = false
    var backupExporting = false
    var backupImporting = false
    var backupIncludeLogs = false
    var backupIncludeTraces = false
    var backupIncludeLsp = false
    /// On by default: the export is sealed with `backupPassword` (kept in memory only, cleared after a save).
    var backupEncrypt = true
    var backupPassword = ""
    var backupPasswordRepeat = ""
    /// A protected archive was refused for its password: the import waits here for the user to type it.
    var backupAskImportPassword = false
    var backupImportPasswordWrong = false
    var backupImportPassword = ""
    var backupPendingImport: (url: URL, mode: String)?
    let restoredGrants = RestoredFolderGrantsModel()

    // MARK: - Shell / Hooks

    var hooksJson: String = ""
    var hooksPath: String = ""
    var hooksLoading = false
    var hooksSaving = false
    var hooksMessage: String?
    /// The hooks message reports a failure (styled as an error, in any UI language).
    var hooksMessageIsError = false
    /// Claude Code hooks shown read-only beside `.mokun/hooks.json`; nil when none are declared.
    var importedHooks: ImportedProjectHooks?
    var importedHooksApproving = false
    var importedHooksMessage: String?
    var importedHooksMessageIsError = false
    /// The hooks file as saved runs; the note says why it does not.
    var projectHooksAreTrusted = false
    var projectHooksTrustNote: String?
    var skillHookApprovals: [SkillHookApproval] = []
    var skillHookApprovalsLoading = false
    var skillHookApprovalsError: String?
    /// Skill whose revoke is in flight (row shows progress, button disabled).
    var skillHookRevokingId: String?

    // MARK: - Advanced

    var isResetting = false

    private var saveTask: Task<Void, Never>?
    /// The project the unsaved edit was made for; a project switch must not redirect it.
    private var pendingSaveRoot: String?
    @ObservationIgnored private let languageServerLoad = LatestTaskSlot()
    @ObservationIgnored private let languageServerMutations = SerialTaskQueue()
    /// Pane flights live in `SettingsViewModel+RemainingPanes` / `+Backup` — internal so that
    /// same-module extension can cancel/replace them (Swift `private` is file-scoped).
    @ObservationIgnored let hooksLoad = LatestTaskSlot()
    @ObservationIgnored let hooksMutations = SerialTaskQueue()
    @ObservationIgnored let skillHookLoad = LatestTaskSlot()
    @ObservationIgnored let skillHookMutations = SerialTaskQueue()
    @ObservationIgnored let advancedMutations = SerialTaskQueue()
    @ObservationIgnored let backupMutations = SerialTaskQueue()

    static let saveDebounceMilliseconds: UInt64 = 400

    /// An edit is waiting in the save debounce (or its flush).
    private(set) var hasPendingSave = false
    /// The write under way, until the runtime answers: its edit is not in `latestSaved` yet.
    @ObservationIgnored private var writing: (revision: Int, projectRoot: String?)?

    /// The snapshot the next edit applies to: our own copy while an edit of
    /// ours is unsaved, otherwise the newest settings any editor saved — so a
    /// stale copy never writes back fields another pane changed meanwhile.
    func editableSettings(latestSaved: AppSettings?, projectRoot: String? = nil) -> AppSettings? {
        if hasPendingSave { return settings }
        if let writing, writing.projectRoot == projectRoot { return settings }
        return latestSaved ?? settings
    }

    func cancelPendingWork() {
        saveTask?.cancel()
        saveTask = nil
        languageServerLoad.cancel()
        languageServerMutations.cancelAll()
        hooksLoad.cancel()
        hooksMutations.cancelAll()
        skillHookLoad.cancel()
        skillHookMutations.cancelAll()
        advancedMutations.cancelAll()
        backupMutations.cancelAll()
        hasPendingSave = false
        writing = nil
        isSaving = false
        languageServersLoading = false
        languageServerInstalling = nil
        hooksLoading = false
        hooksSaving = false
        importedHooksApproving = false
        skillHookApprovalsLoading = false
        skillHookRevokingId = nil
        isResetting = false
        backupExporting = false
        backupImporting = false
    }

    /// Runs a read as the newest of its kind and returns when it finished; its flag resets only for the newest.
    func runLatest(
        _ slot: LatestTaskSlot,
        finally: @escaping @MainActor () -> Void,
        _ work: @escaping @MainActor () async -> Void
    ) async {
        slot.start({ _ in await work() }, finally: finally)
        await slot.waitUntilIdle()
    }

    /// Runs a mutation to the end after every earlier one; a later request never cancels it.
    func runQueued(_ queue: SerialTaskQueue, _ work: @escaping @MainActor () async -> Void) async {
        queue.enqueue(work)
        await queue.waitUntilIdle()
    }

    // MARK: - Core load / save

    /// Load with revision guard — discards server snapshots if the user edited mid-flight.
    func reload(
        apiService: some SettingsAPI,
        apply: (AppSettings) -> Void
    ) async {
        let revisionAtStart = saveRevision
        // The project the panes speak for now; an answer for another one is dropped.
        let root = apiService.projectScopeRoot
        func isCurrent() -> Bool { saveRevision == revisionAtStart && apiService.projectScopeRoot == root }

        if let cached = apiService.cachedSettings(forProjectRoot: root) {
            // Same guard as `fresh` below: a reconnect-triggered reload during
            // the save debounce must not visually revert the user's edit.
            guard isCurrent() else { return }
            apply(cached)
            isLoading = false
            if let fresh = try? await apiService.refreshSettingsCache(projectRoot: root) {
                guard isCurrent() else { return }
                apply(fresh)
                errorMessage = nil
            }
            return
        }
        isLoading = true
        defer { isLoading = false }
        do {
            let fresh = try await apiService.refreshSettingsCache(projectRoot: root)
            guard isCurrent() else { return }
            apply(fresh)
            errorMessage = nil
        } catch {
            errorMessage = String(localized: "Failed to load settings: \(error.localizedDescription)")
        }
    }

    func load(apiService: some SettingsAPI) async {
        isLoading = settings == nil
        errorMessage = nil
        let result = await apiService.loadSettingsCached(force: false, projectRoot: apiService.projectScopeRoot)
        settings = result.settings
        isLoading = false
        if result.settings == nil {
            errorMessage = String(localized: "Could not load settings")
        }
    }

    /// Debounced persist — coalesces rapid toggles into one IPC write.
    func scheduleSave(
        apiService: some SettingsAPI,
        delayMilliseconds: UInt64 = 400,
        onSuccess: (() -> Void)? = nil,
        onFailure: ((String) -> Void)? = nil
    ) {
        guard let settings else { return }
        let snapshot = settings
        saveRevision &+= 1
        let revision = saveRevision
        if !hasPendingSave { pendingSaveRoot = apiService.projectScopeRoot }
        let root = pendingSaveRoot
        hasPendingSave = true
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(delayMilliseconds))
            guard !Task.isCancelled else { return }
            await self?.persist(
                settings: snapshot,
                revision: revision,
                projectRoot: root,
                apiService: apiService,
                onSuccess: onSuccess,
                onFailure: onFailure
            )
        }
    }

    /// Flush a pending debounced save immediately (Settings pane closing) so
    /// the last edits are not dropped by `cancelPendingWork`. Coalesces to the
    /// latest revision; no-op when nothing is pending.
    func flushPendingSave(apiService: some SettingsAPI) {
        // Writing an unchanged snapshot is not harmless: another editor (the
        // Providers pane, the composer) may have saved newer values since.
        guard hasPendingSave else { return }
        saveTask?.cancel()
        saveTask = nil
        guard let settings else { return }
        let snapshot = settings
        saveRevision &+= 1
        let revision = saveRevision
        let root = pendingSaveRoot
        saveTask = Task { [weak self] in
            await self?.persist(
                settings: snapshot,
                revision: revision,
                projectRoot: root,
                apiService: apiService,
                onSuccess: nil,
                onFailure: nil
            )
        }
    }

    func persist(
        settings: AppSettings,
        revision: Int,
        projectRoot: String?,
        apiService: some SettingsAPI,
        onSuccess: (() -> Void)?,
        onFailure: ((String) -> Void)?
    ) async {
        guard revision == saveRevision else { return }
        hasPendingSave = false
        writing = (revision, projectRoot)
        isSaving = true
        defer {
            isSaving = false
            if writing?.revision == revision { writing = nil }
        }
        do {
            _ = try await apiService.updateSettings(settings, replaceAllowedCommands: false, workspaceRoot: projectRoot)
            guard revision == saveRevision else { return }
            onSuccess?()
        } catch {
            guard revision == saveRevision else { return }
            let message = error.localizedDescription
            errorMessage = message
            onFailure?(message)
        }
    }

    // MARK: - Language Servers

    func loadLanguageServers(apiService: MokunAPIService) async {
        await runLatest(languageServerLoad, finally: { [weak self] in self?.languageServersLoading = false }) { [weak self] in
            await self?.performLoadLanguageServers(apiService: apiService)
        }
    }

    func installLanguageServer(_ server: LspServerStatus, apiService: MokunAPIService) async {
        await runQueued(languageServerMutations) { [weak self] in
            await self?.performInstallLanguageServer(server, apiService: apiService)
        }
    }

    private func performLoadLanguageServers(apiService: MokunAPIService) async {
        languageServersLoading = true
        defer { if !Task.isCancelled { languageServersLoading = false } }
        do {
            languageServers = try await apiService.listLanguageServers()
        } catch {
            guard !Task.isCancelled else { return }
            languageServerMessage =
                String(localized: "Could not read language server status: \(error.localizedDescription)")
        }
    }

    private func performInstallLanguageServer(
        _ server: LspServerStatus,
        apiService: MokunAPIService
    ) async {
        languageServerInstalling = server.id
        languageServerMessage = String(localized: "Installing \(server.label)… this can take a minute.")
        defer { languageServerInstalling = nil }
        do {
            let outcome = try await apiService.installLanguageServer(id: server.id)
            guard !Task.isCancelled else { return }
            languageServerMessage = outcome.message
            await performLoadLanguageServers(apiService: apiService)
        } catch {
            guard !Task.isCancelled else { return }
            languageServerMessage = String(localized: "Install failed: \(error.localizedDescription)")
        }
    }
}
