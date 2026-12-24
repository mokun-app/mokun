// ViewModels/LocalModelsViewModel.swift
// The installed local models and the actions on them, shared by the onboarding and Settings › Providers.
// Engine, downloads and suggestions come with the state (`AgentState.localEngine`).

import Foundation
import Observation

@MainActor
@Observable
final class LocalModelsViewModel {
    private(set) var library: LocalLibrary?
    let makers = ModelMakers()
    private(set) var isLoading = false
    /// Why the last action did not work.
    var errorMessage: String?
    /// What that action was for: a model, a repository, a folder.
    private(set) var errorId: String?
    /// Why the models could not be read.
    private(set) var loadError: String?
    var prefersSmaller = false
    /// The model or repository an action is running for.
    private(set) var busyId: String?
    /// A download that left the list; the library read after it says what became of it.
    private(set) var arriving: LocalDownload?

    @ObservationIgnored private var followed: [LocalDownload] = []
    @ObservationIgnored private let loadSlot = LatestTaskSlot()

    /// The models are on this Mac and in the runtime's list, the suggestion is on its way.
    func prepare(_ api: any LocalModelsServing) {
        load(api)
        Task { try? await api.suggestLocalModel() }
    }

    func load(_ api: any LocalModelsServing) {
        isLoading = true
        loadSlot.start({ [weak self] isCurrent in
            var failure: String?
            var answer: LocalLibrary?
            do { answer = try await api.localLibrary() } catch { failure = LocalModelText.refusal(error) }
            guard let self, isCurrent() else { return }
            if let answer { library = answer }
            loadError = failure
            arriving = nil
        }, finally: { [weak self] in self?.isLoading = false })
    }

    func waitUntilIdle() async { await loadSlot.waitUntilIdle() }

    func cancelPendingWork() {
        loadSlot.cancel()
        isLoading = false
    }

    /// Reads the folders again: files may have been put there while the user was in another app.
    func lookAgain(_ api: any LocalModelsServing) {
        if library != nil || loadError != nil { load(api) }
    }

    /// Reads the library again when a download has left the list.
    func follow(_ downloads: [LocalDownload], _ api: any LocalModelsServing) {
        let left = followed.first { old in !downloads.contains { $0.id == old.id } }
        followed = downloads
        guard let left else { return }
        arriving = left
        load(api)
    }

    // MARK: - Actions

    @discardableResult
    func download(repo: String, version: String, _ api: any LocalModelsServing) async -> Bool {
        await act(on: repo) { try await api.downloadLocalModel(repo: repo, version: version) }
    }

    func pauseOrResume(_ download: LocalDownload, _ api: any LocalModelsServing) async {
        let stands = download.phase == .paused || download.phase == .failed
        await act(on: download.id) { try await api.actOnLocalModel(stands ? .resume : .pause, id: download.id) }
    }

    func cancel(_ download: LocalDownload, _ api: any LocalModelsServing) async {
        await act(on: download.id) { try await api.actOnLocalModel(.cancel, id: download.id) }
    }

    func remove(_ model: LocalModel, _ api: any LocalModelsServing) async {
        await act(on: model.id) { try await api.actOnLocalModel(.remove, id: model.id) }
        load(api)
    }

    /// Adds a folder, makes it the place for new models, or takes it out of the list. The files stay where they are.
    func useFolder(_ path: String, as use: LocalModelFolderUse, _ api: any LocalModelsServing) async {
        await act(on: path) { try await api.useLocalModelFolder(path, as: use) }
        load(api)
    }

    func unload(_ api: any LocalModelsServing) async {
        await act(on: "") { try await api.unloadLocalModel() }
    }

    /// Deletes what the engine has read and kept on disk.
    func clearSaved(_ api: any LocalModelsServing) async {
        await act(on: "") { try await api.clearLocalEngineSaved() }
        load(api)
    }

    /// `id`: the repository the sign-in is for, where there is one.
    func actOnHubAccount(_ action: HubAccountAction, for id: String = "", _ api: any LocalModelsServing) async {
        await act(on: id) { try await api.actOnHubAccount(action) }
    }

    @discardableResult
    private func act(on id: String, _ work: () async throws -> Void) async -> Bool {
        busyId = id
        errorMessage = nil
        defer { busyId = nil }
        do {
            try await work()
            return true
        } catch {
            errorMessage = LocalModelText.refusal(error)
            errorId = id
            return false
        }
    }
}

extension ProvidersViewModel {
    func setUsesOtherAppsModels(_ on: Bool, apiService: MokunAPIService) async {
        await changeLocalEngine(apiService) { $0.useOtherAppsModels = on }
    }

    /// The program that runs local models; nil is the one Mokun brings along.
    func setLocalEngineFile(_ url: URL?, apiService: MokunAPIService) async {
        await changeLocalEngine(apiService) { $0.engineFile = url?.path }
    }

    /// Takes these engines out of the hint for good.
    func hideFasterEngines(_ hint: FasterEngineHint, apiService: MokunAPIService) async {
        await changeLocalEngine(apiService) { $0.hiddenEngines = ($0.hiddenEngines ?? []) + hint.engines.map(\.id) }
    }

    /// The runtime saved these choices itself; the settings on screen follow, so a later save keeps them.
    func noteCustomized(_ id: String, _ choices: LocalModelChoices) {
        var engine = settings?.localEngine ?? LocalEngineChoices()
        engine.models = (engine.models ?? [:]).merging([id: choices]) { $1 }
        if choices.isAutomatic { engine.models?[id] = nil }
        settings?.localEngine = engine
    }

    private func changeLocalEngine(_ apiService: MokunAPIService, _ change: (inout LocalEngineChoices) -> Void) async {
        guard settings != nil else { return }
        var choices = settings?.localEngine ?? LocalEngineChoices()
        change(&choices)
        settings?.localEngine = choices
        saveSettings(apiService: apiService)
        await saves.waitUntilIdle()
    }

    /// Makes an installed local model the one chats run on; the other local models in the chat menu stay there.
    func useLocalModel(_ id: String, apiService: MokunAPIService) async {
        selectProvider(LocalEngineChoices.providerId)
        let others = settings?.shownEnabledModels.filter { $0.provider == LocalEngineChoices.providerId && $0.model != id } ?? []
        _ = await commitModelSelection([id] + others.map(\.model), makeLive: true, apiService: apiService)
    }
}
