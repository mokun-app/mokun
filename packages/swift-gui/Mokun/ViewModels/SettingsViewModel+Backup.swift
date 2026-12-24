import Foundation

/// Backup pane actions (local zip export/import, project index rebuild) live in one ViewModel owner.
extension SettingsViewModel {
    // MARK: - Local zip backup

    static let minimumBackupPasswordLength = 8

    /// Why the export cannot start yet; nil when it is unprotected or the password is confirmed.
    var backupPasswordProblem: String? {
        guard backupEncrypt else { return nil }
        if backupPassword.count < Self.minimumBackupPasswordLength {
            return String(localized: "Use at least 8 characters.")
        }
        if backupPassword != backupPasswordRepeat {
            return String(localized: "The passwords do not match.")
        }
        return nil
    }

    func exportMokunBackup(to url: URL, apiService: MokunAPIService, appState: MokunAppState) async {
        backupExporting = true
        await runQueued(backupMutations) { [weak self] in
            guard let self else { return }
            defer { backupExporting = false }
            do {
                let result = try await apiService.exportMokunBackup(
                    destinationPath: url.path,
                    includeLogs: backupIncludeLogs,
                    includeTraces: backupIncludeTraces,
                    includeLsp: backupIncludeLsp,
                    password: backupEncrypt ? backupPassword : nil
                )
                guard !Task.isCancelled else { return }
                if result.success {
                    // The password is not kept once the file is written.
                    backupPassword = ""
                    backupPasswordRepeat = ""
                    let saved = String(localized: "Backup saved")
                    appState.showToast(result.exportNotice.map { "\(saved). \($0)" } ?? saved, isError: false)
                } else {
                    appState.showToast(result.error ?? String(localized: "Backup export failed"), isError: true)
                }
            } catch {
                guard !Task.isCancelled else { return }
                appState.showToast(String(localized: "Backup export failed — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    /// The password sheet's "Import": retry the archive that was refused, with what was typed.
    func retryPendingImport(
        apiService: MokunAPIService,
        appState: MokunAppState,
        afterRestore: @escaping @MainActor () async -> Void = {}
    ) async {
        guard let pending = backupPendingImport else { return }
        let password = backupImportPassword
        backupImportPassword = ""
        backupAskImportPassword = false
        await importMokunBackup(from: pending.url, mode: pending.mode, password: password, apiService: apiService, appState: appState, afterRestore: afterRestore)
    }

    func importMokunBackup(
        from url: URL,
        mode: String,
        password: String? = nil,
        apiService: MokunAPIService,
        appState: MokunAppState,
        afterRestore: @escaping @MainActor () async -> Void = {}
    ) async {
        backupImporting = true
        await runQueued(backupMutations) { [weak self] in
            guard let self else { return }
            defer { backupImporting = false }
            let accessed = url.startAccessingSecurityScopedResource()
            defer { if accessed { url.stopAccessingSecurityScopedResource() } }
            do {
                let result = try await apiService.importMokunBackup(
                    archivePath: url.path,
                    mode: mode,
                    password: password
                )
                guard !Task.isCancelled else { return }
                if result.needsPassword {
                    backupPendingImport = (url, mode)
                    backupImportPasswordWrong = result.errorCode == "wrong_password"
                    backupAskImportPassword = true
                } else if result.success {
                    backupPendingImport = nil
                    if let waiting = result.pendingFolderGrants { restoredGrants.show(waiting) }
                    await reloadCachesAfterRestore(apiService: apiService, afterRestore: afterRestore)
                    let skipped = result.skippedSessions ?? 0
                    let imported = result.importedSessions ?? 0
                    let plansWaiting = (result.skippedProjectRoots ?? []).isEmpty
                        ? ""
                        : " " + String(localized: "Task plans for project folders that are not on this Mac yet are kept. They return when you open those folders.")
                    let importNotice = result.importNotice.map { " " + $0 } ?? ""
                    appState.showToast(
                        String(localized: "Imported \(imported) session files (\(skipped) skipped). Restart Mokun if memories look stale.") + plansWaiting + importNotice,
                        isError: false
                    )
                } else {
                    appState.showToast(result.error ?? String(localized: "Backup import failed"), isError: true)
                }
            } catch {
                guard !Task.isCancelled else { return }
                appState.showToast(String(localized: "Backup import failed — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    /// A restore, or allowing folder access it held back, changed settings, sessions and projects on disk; every cached
    /// copy is stale, and the next edit would write it back over the change.
    func reloadCachesAfterRestore(
        apiService: MokunAPIService,
        afterRestore: @MainActor () async -> Void
    ) async {
        apiService.invalidateSessionsCache()
        apiService.invalidateMemoriesCache()
        apiService.invalidateMcpServersCache()
        apiService.sessionListUpdateCount += 1
        apiService.cachedProjectSettings = [:]
        _ = try? await apiService.refreshSettingsCache()
        if let fresh = try? await apiService.refreshSettingsCache(projectRoot: apiService.projectScopeRoot) {
            settings = fresh
            saveRevision &+= 1
        }
        await afterRestore()
    }

    // MARK: - Project index rebuild

    /// Async rebuild with re-entrancy guard. The synchronous variant never let
    /// SwiftUI render the progress state, `.disabled(indexRebuilding)` never
    /// engaged (double-click ran two concurrent rebuilds), and the disk walk
    /// blocked the main thread for its whole duration.
    /// `rebuild` returns the project count after the rebuild.
    func runRebuildIndex(appState: MokunAppState, rebuild: @escaping @MainActor () async throws -> Int) {
        guard !indexRebuilding else { return }
        indexRebuilding = true
        Task { [weak self] in
            await self?.finishRebuildIndex(appState: appState, rebuild: rebuild)
        }
    }

    private func finishRebuildIndex(appState: MokunAppState, rebuild: @MainActor () async throws -> Int) async {
        defer { indexRebuilding = false }
        do {
            let projectCount = try await rebuild()
            appState.showToast(String(localized: "Index rebuilt from \(projectCount) projects on disk."), isError: false)
        } catch {
            appState.showToast(String(localized: "Index rebuild failed — \(error.localizedDescription)"), isError: true)
        }
    }
}
