// ViewModels/OnboardingViewModel.swift
// State of the first-run onboarding: the current step, the runtime link the
// steps talk to, the personalization draft and the summary of the last step.
// Providers and connectors are the Settings view models themselves — the
// onboarding adds no provider or MCP plane of its own.

import Foundation
import Observation

@MainActor
@Observable
final class OnboardingViewModel {
    enum Link: Equatable {
        case connecting
        case ready
        case unavailable
    }

    private(set) var step: OnboardingStep = .welcome
    /// What the bring step imported, for the last step's summary.
    private(set) var imported: ImportOutcome?
    private(set) var movesForward = true
    var link: Link = .connecting
    var personalization = PersonalizationValues()
    /// The provider whose key dialog is open.
    var keyRequest: ProviderDef?

    let providers = ProvidersViewModel()
    let localServers = OnboardingLocalServersModel()
    let localModels = LocalModelsViewModel()
    /// "Set up…" on Mokun's row: its own engine leads although a server is running.
    var prefersOwnEngine = false
    let connectors = MCPViewModel()
    let activeTools = ActiveToolsSettingsModel()
    /// The "bring what other assistants know" step; the Settings sheet runs the same model.
    let importFlow = ImportFlowModel()
    let terminalCommand: TerminalCommandModel
    /// `AppSettings.chatDisabledTools` and `chatEnabledTools` as the connect step edits them.
    private(set) var toolSwitches = ActiveToolSwitches()
    private var loadedToolSwitches = ActiveToolSwitches()

    /// Why the last settings save did not go through; the step that saved shows it.
    private(set) var saveFailure: String?
    private var saveTask: Task<Void, Never>?
    private var didLoadPersonalization = false

    init(terminalCommand: TerminalCommandModel = TerminalCommandModel()) {
        self.terminalCommand = terminalCommand
    }

    // MARK: - Navigation

    func go(to target: OnboardingStep) {
        movesForward = target.rawValue >= step.rawValue
        step = target
    }

    func advance() { if let next = step.next { go(to: next) } }
    func goBack() { if let previous = step.previous { go(to: previous) } }
    func skipSetup() { go(to: .ready) }

    // MARK: - Runtime link

    /// The steps read and write settings through the chat runtime the app
    /// already warms at launch. Attaching the API service to it leaves the
    /// window on the start screen: `RuntimeManager.state` is untouched.
    func connectRuntime(runtimeManager: RuntimeManager, apiService: MokunAPIService, chatProjects: ChatProjectStore) async {
        guard !MokunRuntimeEnvironment.isInert else { return }
        if !apiService.isConnected {
            link = .connecting
            guard let root = try? chatProjects.ensureActiveProjectRoot(),
                  let pooled = await runtimeManager.warmChatRuntime(workspace: root) else {
                link = .unavailable
                return
            }
            apiService.warmsAllProjectSessions = true
            apiService.configure(port: pooled.port, token: pooled.token)
            for _ in 0..<80 where !apiService.isConnected {
                try? await Task.sleep(nanoseconds: 250_000_000)
                if Task.isCancelled { return }
            }
            guard apiService.isConnected else {
                link = .unavailable
                return
            }
            await apiService.restoreSettingsToNode()
        }
        link = .ready
        await loadPersonalization(apiService: apiService)
    }

    // MARK: - Personalization

    func loadPersonalization(apiService: MokunAPIService) async {
        guard !didLoadPersonalization else { return }
        let settings: AppSettings?
        if let cached = apiService.cachedSettings {
            settings = cached
        } else {
            settings = try? await apiService.refreshSettingsCache()
        }
        guard let settings else { return }
        didLoadPersonalization = true
        personalization = PersonalizationValues(settings: settings)
        toolSwitches = settings.activeToolSwitches
        loadedToolSwitches = toolSwitches
    }

    // MARK: - Import

    /// An import changed the stored profile and style: the You step reads them again.
    func importCommitted(_ outcome: ImportOutcome, apiService: MokunAPIService) {
        self.imported = outcome
        didLoadPersonalization = false
        Task { await loadPersonalization(apiService: apiService) }
        advance()
    }

    // MARK: - Tools

    /// A switch writes at once: there is no typing to wait for.
    func switchToolGroup(_ group: ActiveToolGroup, on: Bool, apiService: MokunAPIService) {
        activeTools.hold(group.tools, on: on)
        toolSwitches = ActiveToolsSettingsModel.switchingGroup(group, on: on, in: toolSwitches)
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            await self?.persist(apiService: apiService)
            self?.activeTools.load(apiService)
        }
    }

    /// Takes an edit; the save follows the typing after a short pause.
    func update(_ values: PersonalizationValues, apiService: MokunAPIService) {
        personalization = values
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 400_000_000)
            guard !Task.isCancelled else { return }
            await self?.persist(apiService: apiService)
        }
    }

    /// Writes a pending edit now (leaving a step, finishing).
    func flush(apiService: MokunAPIService) async {
        guard let task = saveTask else { return }
        task.cancel()
        saveTask = nil
        await persist(apiService: apiService)
    }

    private func persist(apiService: MokunAPIService) async {
        guard didLoadPersonalization, var settings = apiService.cachedSettings else { return }
        personalization.apply(to: &settings)
        settings.activeToolSwitches = toolSwitches
        do {
            _ = try await apiService.updateSettings(settings)
            saveFailure = nil
        } catch {
            saveFailure = error.localizedDescription
        }
    }

    // MARK: - Progress

    func progress(apiService: MokunAPIService) -> OnboardingProgress {
        OnboardingProgress(
            hasModel: apiService.cachedSettings?.hasSelectedProvider == true || arrivingModel(apiService) != nil,
            imported: imported != nil,
            connectedAnApp: !connectedTitles.isEmpty,
            changedLargeTools: toolSwitches != loadedToolSwitches,
            hasTerminalCommand: terminalCommand.status == .on,
            values: personalization
        )
    }

    /// The onboarding choices' tools that are off for the current switches.
    private var offLargeTools: [String] {
        (activeTools.catalog?.onboarding ?? []).flatMap(\.tools)
            .filter { !activeTools.isOn($0) }
            .map(\.name)
    }

    private var connectedTitles: [String] {
        connectors.remoteConnectors.filter(\.isInstalled).map(\.title) + connectors.customServerNames
    }

    /// A local model on its way: chats start with it as soon as it is here.
    func arrivingModel(_ apiService: MokunAPIService) -> String? {
        apiService.chromeState?.localEngine?.downloads.first { $0.phase != .failed }?.name
    }

    // MARK: - Summary

    func summary(apiService: MokunAPIService) -> [OnboardingSummaryRow] {
        let settings = apiService.cachedSettings
        let providerName = settings.map {
            ProviderLabels.label(for: $0.liveProviderId, slots: $0.customProviders, catalog: apiService.cachedProviderCatalog)
        }
        return OnboardingSummary.rows(
            settings: settings,
            providerName: providerName,
            modelName: settings.flatMap { settings in
                apiService.chromeState?.modelChoices?
                    .first { $0.provider == settings.liveProviderId && $0.model == settings.defaultModel }?.displayName
            },
            arrivingModel: arrivingModel(apiService),
            connectorTitles: connectedTitles,
            disabledTools: offLargeTools,
            values: personalization,
            imported: imported,
            hasTerminalCommand: terminalCommand.status == .on
        )
    }
}
