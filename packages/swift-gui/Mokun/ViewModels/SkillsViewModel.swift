import Foundation
import Observation

/// Owns skills list load/refresh and install flights for `SkillsView`.
@MainActor
@Observable
final class SkillsViewModel {
    var skills: [SkillState] = [] { didSet { refilter() } }
    var searchText = "" { didSet { refilter() } }
    /// `skills` filtered by `searchText`, sorted by name; recomputed on input change, not per body pass.
    private(set) var filteredSkills: [SkillState] = []
    var isLoading = false
    var isInstalling = false
    var installScope: SkillsView.SkillInstallScope = .global
    var installError: String?
    var selectedSkill: SkillState?
    var skillsPanel: SkillsView.SkillsPanel = .installed

    @ObservationIgnored private let loadSlot = LatestTaskSlot()
    @ObservationIgnored private let mutations = SerialTaskQueue()

    func cancelPendingWork() {
        loadSlot.cancel()
        mutations.cancelAll()
        isLoading = false
        isInstalling = false
    }

    private func refilter() {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        let matching = query.isEmpty ? skills : skills.filter {
            $0.name.localizedCaseInsensitiveContains(searchText) ||
            $0.description.localizedCaseInsensitiveContains(searchText)
        }
        filteredSkills = matching.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    func loadSkills(apiService: MokunAPIService, appState: MokunAppState, force: Bool = false) {
        loadSlot.start({ [weak self] isCurrent in
            await self?.performLoadSkills(apiService: apiService, appState: appState, force: force, isCurrent: isCurrent)
        }, finally: { [weak self] in self?.isLoading = false })
    }

    private func performLoadSkills(
        apiService: MokunAPIService,
        appState: MokunAppState,
        force: Bool,
        isCurrent: @MainActor () -> Bool
    ) async {
        guard isCurrent() else { return }
        if !force,
           let cached = apiService.cachedSkills,
           apiService.cachedSkillsVersion == (apiService.currentState?.skillsVersion ?? 0),
           apiService.cachedSkillsListUpdateCount == apiService.skillListUpdateCount,
           apiService.cachedSkillsRoot == apiService.projectScopeRoot {
            skills = cached
            isLoading = false
            do {
                let fresh = try await apiService.refreshSkillsCache()
                if isCurrent() { skills = fresh }
            } catch {
                guard isCurrent() else { return }
                appState.showToast(
                    String(localized: "Could not refresh skills — \(error.localizedDescription)"),
                    isError: true
                )
            }
            return
        }
        if let cached = apiService.cachedSkills, skills.isEmpty, apiService.cachedSkillsRoot == apiService.projectScopeRoot {
            skills = cached
        }
        isLoading = skills.isEmpty
        do {
            let fresh = try await apiService.refreshSkillsCache()
            if isCurrent() { skills = fresh }
        } catch {
            guard isCurrent() else { return }
            if skills.isEmpty {
                skills = apiService.cachedSkills ?? []
            }
            appState.showToast(
                String(localized: "Could not load skills — \(error.localizedDescription)"),
                isError: true
            )
        }
    }

    /// Turns a skill on or off for the open project only.
    func setEnabled(_ id: String, enabled: Bool, apiService: MokunAPIService, appState: MokunAppState) {
        if let index = skills.firstIndex(where: { $0.id == id }) { skills[index].projectEnabled = enabled }
        mutations.enqueue { [weak self] in
            do {
                _ = try await apiService.setSkillEnabled(id: id, enabled: enabled)
            } catch {
                guard !Task.isCancelled else { return }
                appState.showToast(
                    String(localized: "Could not update skill — \(error.localizedDescription)"),
                    isError: true
                )
            }
            self?.loadSkills(apiService: apiService, appState: appState, force: true)
        }
    }

    func installSkillPackage(
        from url: URL,
        apiService: MokunAPIService,
        appState: MokunAppState
    ) {
        isInstalling = true
        installError = nil
        let scope = installScope
        let didStart = url.startAccessingSecurityScopedResource()
        mutations.enqueue { [weak self] in
            defer {
                if didStart { url.stopAccessingSecurityScopedResource() }
                self?.isInstalling = false
            }
            do {
                let result = try await apiService.installSkill(at: url.path, scope: scope.rawValue)
                guard let self else { return }
                if result.success {
                    installError = nil
                    if let notice = result.installNotice { appState.showToast(notice, isError: true) }
                    loadSkills(apiService: apiService, appState: appState, force: true)
                } else {
                    installError = result.error ?? String(localized: "Skill installation failed.")
                }
            } catch {
                guard !Task.isCancelled else { return }
                self?.installError = error.localizedDescription
            }
        }
    }
}
