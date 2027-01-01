import Foundation
import AppKit

/// Shell hooks, knowledge, models, and advanced import/reset —
/// kept out of the primary `SettingsViewModel` file so that type stays focused
/// on core settings + the first pane migrations (AGENTS.md module size).
extension SettingsViewModel {
    // MARK: - Project hooks

    func reloadHooks(apiService: MokunAPIService) async {
        guard apiService.isConnected else { return }
        await runLatest(hooksLoad, finally: { [weak self] in self?.hooksLoading = false }) { [weak self] in
            await self?.performReloadHooks(apiService: apiService)
        }
    }

    func saveHooks(apiService: MokunAPIService) async {
        await runQueued(hooksMutations) { [weak self] in
            await self?.performSaveHooks(apiService: apiService)
        }
    }

    /// The user allowed the hooks of `source` exactly as shown (their hash).
    func allowHooks(of source: ProjectHookSource, apiService: MokunAPIService) async {
        guard let hash = source.hash else { return }
        await answerAboutHooks(apiService) { try await apiService.trustHookSource(source.id, hash: hash) }
    }

    /// Switches one hook, or every hook of the project when `hook` is nil.
    func switchHook(_ hook: ProjectHook?, on: Bool, apiService: MokunAPIService) async {
        await answerAboutHooks(apiService) { try await apiService.switchProjectHook(hook?.id, on: on) }
    }

    private func answerAboutHooks(
        _ apiService: MokunAPIService, _ call: @escaping () async throws -> ProjectHooksPayload
    ) async {
        await runQueued(hooksMutations) { [weak self] in
            guard let self else { return }
            hookAnswerPending = true
            projectHooksError = nil
            defer { hookAnswerPending = false }
            do {
                let payload = try await call()
                guard !Task.isCancelled else { return }
                projectHooks = payload
            } catch {
                guard !Task.isCancelled else { return }
                projectHooksError = error.localizedDescription
                // The files may have changed since they were shown: show what is on disk now.
                if let fresh = try? await apiService.getProjectHooks(), !Task.isCancelled { projectHooks = fresh }
            }
        }
    }

    func insertHookTemplate() {
        hooksJson = """
        {
          "enabled": true,
          "hooks": {
            "PreToolUse": [
              {
                "matcher": "shell_exec|shell_start",
                "hooks": [
                  {
                    "type": "command",
                    "command": "node .mokun/hooks/block-dangerous-shell.js",
                    "timeoutMs": 10000
                  }
                ]
              }
            ],
            "PostToolUse": [
              {
                "matcher": "workspace_write|workspace_edit|workspace_replace|workspace_create",
                "hooks": [
                  {
                    "type": "command",
                    "command": "npm run format --silent",
                    "timeoutMs": 30000
                  }
                ]
              }
            ],
            "Stop": [
              {
                "hooks": [
                  {
                    "type": "command",
                    "command": "printf '{\\"systemMessage\\":\\"Task finished\\"}'"
                  }
                ]
              }
            ]
          }
        }
        """
    }

    func revealHooksFile() {
        guard !hooksPath.isEmpty else { return }
        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: hooksPath)])
    }

    private func performReloadHooks(apiService: MokunAPIService) async {
        hooksLoading = true
        hooksMessage = nil
        hooksMessageIsError = false
        do {
            let payload = try await apiService.getProjectHooks()
            guard !Task.isCancelled else { return }
            hooksJson = payload.json
            hooksPath = payload.path
            projectHooks = payload
            projectHooksError = nil
        } catch {
            guard !Task.isCancelled else { return }
            hooksMessage = String(localized: "Failed to load hooks: \(error.localizedDescription)")
            hooksMessageIsError = true
            projectHooksError = hooksMessage
        }
    }

    private func performSaveHooks(apiService: MokunAPIService) async {
        hooksSaving = true
        hooksMessage = nil
        hooksMessageIsError = false
        defer { hooksSaving = false }
        do {
            let payload = try await apiService.updateProjectHooks(json: hooksJson)
            guard !Task.isCancelled else { return }
            hooksJson = payload.json
            hooksPath = payload.path
            projectHooks = payload
            hooksMessage = String(localized: "Hooks saved and approved.")
        } catch {
            guard !Task.isCancelled else { return }
            hooksMessage = String(localized: "Failed to save hooks: \(error.localizedDescription)")
            hooksMessageIsError = true
        }
    }

    // MARK: - Advanced import / reset

    func importSettings(
        from url: URL,
        apiService: MokunAPIService,
        appState: MokunAppState,
        apply: @escaping (AppSettings) -> Void
    ) async {
        await runQueued(advancedMutations) { [weak self] in
            guard let self else { return }
            do {
                let data = try Data(contentsOf: url)
                var dict = try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
                dict = KeychainService.inject(into: dict)
                let reinjected = try JSONSerialization.data(withJSONObject: dict)
                let merged = try JSONDecoder().decode(AppSettings.self, from: reinjected)
                _ = try await apiService.updateSettings(merged, replaceAllowedCommands: true)
                guard !Task.isCancelled else { return }
                self.settings = merged
                apply(merged)
                appState.showToast(String(localized: "Settings imported"), isError: false)
            } catch {
                guard !Task.isCancelled else { return }
                appState.showToast(String(localized: "Import failed — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    func resetToDefaults(
        apiService: MokunAPIService,
        appState: MokunAppState,
        applyTheme: @escaping (AppSettings) -> Void
    ) async {
        await runQueued(advancedMutations) { [weak self] in
            guard let self else { return }
            self.isResetting = true
            self.errorMessage = nil
            defer { self.isResetting = false }
            do {
                var next = try await apiService.resetSettings()
                apiService.cachedProjectSettings = [:]
                if let root = apiService.projectScopeRoot,
                   let projectView = try? await apiService.refreshSettingsCache(projectRoot: root) {
                    next = projectView
                }
                guard !Task.isCancelled else { return }
                self.settings = next
                applyTheme(next)
                appState.showToast(String(localized: "Settings reset to defaults"), isError: false)
            } catch {
                guard !Task.isCancelled else { return }
                self.errorMessage = error.localizedDescription
            }
        }
    }
}
