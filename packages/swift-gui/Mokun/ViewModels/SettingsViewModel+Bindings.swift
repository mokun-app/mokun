import SwiftUI

/// Editing the loaded settings from a pane: the Settings window and the project home both bind their rows here.
extension SettingsViewModel {
    /// A binding to one field. Every caller sits inside `if let settings` (the Settings window, `ProjectSettingsHost`),
    /// and nothing sets `settings` back to nil once loaded. An edit applies to the newest saved copy (never a stale one that would write
    /// back what another pane changed) and is saved after a short pause.
    func binding<T>(_ keyPath: WritableKeyPath<AppSettings, T>, apiService: MokunAPIService) -> Binding<T> {
        Binding(
            get: { [self] in settings![keyPath: keyPath] },
            set: { [self] newValue in edit(apiService: apiService) { $0[keyPath: keyPath] = newValue } }
        )
    }

    /// Several fields as one edit (one save, one rebase).
    func edit(apiService: MokunAPIService, _ mutate: (inout AppSettings) -> Void) {
        let root = apiService.projectScopeRoot
        guard var current = editableSettings(
            latestSaved: apiService.cachedSettings(forProjectRoot: root), projectRoot: root
        ) else { return }
        mutate(&current)
        settings = current
        save(apiService: apiService)
    }

    func save(apiService: MokunAPIService) {
        scheduleSave(
            apiService: apiService,
            delayMilliseconds: 180,
            onSuccess: { [weak self] in
                // A rejected Keychain write is not a save failure — the settings landed, the secret did not.
                self?.errorMessage = KeychainService.lastWriteError
            },
            onFailure: { [weak self] message in
                self?.errorMessage = String(localized: "Failed to save: \(message)")
            }
        )
    }

    /// "Use the app setting": drops this project's own value of `keys` so it follows the app again, then
    /// refetches what shows them (this pane, the skill and connector lists).
    func useAppSetting(_ keys: [SwitchKey], apiService: MokunAPIService) {
        guard let root = apiService.projectScopeRoot, let current = settings else { return }
        Task { [weak self] in
            do {
                _ = try await apiService.updateSettings(
                    current, replaceAllowedCommands: false, workspaceRoot: root, clearOverrides: keys
                )
                if let fresh = try? await apiService.refreshSettingsCache(projectRoot: root) { self?.settings = fresh }
                await apiService.refetchSwitches()
            } catch {
                self?.errorMessage = String(localized: "Failed to save: \(error.localizedDescription)")
            }
        }
    }
}
