// ViewModels/OnboardingLocalServers.swift
// The local half of the model step: the runtime's list of local model
// servers while the step is on screen, and turning one into the live provider
// through the Providers view model.

import Foundation
import Observation

/// What the model step puts first: the two local servers a layperson most often has, and the two cloud
/// sign-ins that need no technical setup. Everything else waits behind "All providers".
enum OnboardingFeatured {
    static let localKinds = ["lmstudio", "ollama"]

    /// LM Studio, then Ollama, then the rest in the order the runtime found them.
    static func local(_ servers: [DiscoveredLocalServer]) -> [DiscoveredLocalServer] {
        let rank = { (server: DiscoveredLocalServer) in localKinds.firstIndex(of: server.kind) ?? localKinds.count }
        return servers.enumerated()
            .sorted { (rank($0.element), $0.offset) < (rank($1.element), $1.offset) }
            .map(\.element)
    }

    /// The server the model step puts first: the first one that is running with models, in `local` order.
    static func hero(_ servers: [DiscoveredLocalServer]) -> DiscoveredLocalServer? {
        local(servers).first { LocalServerRowState($0).canBeUsed }
    }

    /// The server is the live provider: the one it is configured as, or its built-in id.
    static func isInUse(_ server: DiscoveredLocalServer, settings: AppSettings?) -> Bool {
        guard let settings, settings.hasSelectedProvider else { return false }
        let providerId = server.configuredProviderId ?? server.builtInProviderId
            ?? LocalServerUsePlan.customProviderId(forBaseURL: server.baseUrl, in: settings)
        return providerId == settings.liveProviderId
    }

    /// "Running · model · 131k context" as a server row reads it.
    static func runningText(count: Int, firstModel: String?, context: Int?) -> String {
        var parts = [String(localized: "Running", comment: "Local model server status")]
        if count == 1, let firstModel {
            parts.append(firstModel)
        } else if count > 1 {
            parts.append(String(localized: "\(count) models", comment: "Local model server: number of models listed"))
        }
        if let context, context > 0 {
            parts.append(String(localized: "\(context / 1_000)k context", comment: "Local model server: context window in thousands of tokens"))
        }
        return parts.joined(separator: " · ")
    }

    /// The ChatGPT plan sign-in, then OpenRouter; no other provider is featured.
    static func cloud(_ providers: [ProviderInfo]) -> [ProviderInfo] {
        [providers.first(where: \.usesChatgptPlanSignIn), providers.first { $0.id == "openrouter" }].compactMap { $0 }
    }
}

@MainActor
@Observable
final class OnboardingLocalServersModel {
    /// Rows in the order the runtime returned them.
    private(set) var servers: [DiscoveredLocalServer] = []
    /// False until the first answer arrives, so the column can say it is looking.
    private(set) var hasResult = false
    private(set) var isRefreshing = false
    private(set) var busyId: String?
    var errorMessage: String?

    /// A server started meanwhile shows up within one interval.
    static let pollInterval: Duration = .seconds(4)
    /// A local server lists what it has loaded or installed; the first few become choices in the composer.
    static let modelsEnabledPerServer = 8

    func apply(_ discovery: LocalServerDiscovery) {
        servers = discovery.servers
        hasResult = true
    }

    func refresh(apiService: MokunAPIService) async {
        isRefreshing = true
        defer { isRefreshing = false }
        if let discovery = try? await apiService.discoverLocalServers() { apply(discovery) }
    }

    /// Polls until the surrounding `.task` is cancelled (the step disappears).
    func watch(apiService: MokunAPIService) async {
        while !Task.isCancelled {
            await refresh(apiService: apiService)
            try? await Task.sleep(for: Self.pollInterval)
        }
    }

    // MARK: - Use

    /// `makeLive: false` connects the server without moving the chats that already run elsewhere.
    func use(_ server: DiscoveredLocalServer, providers: ProvidersViewModel, apiService: MokunAPIService, makeLive: Bool = true) async {
        guard LocalServerRowState(server).canBeUsed else { return }
        guard providers.settings != nil else {
            errorMessage = String(localized: "Settings are not available yet.", comment: "Onboarding: runtime not connected")
            return
        }
        busyId = server.id
        errorMessage = nil
        defer { busyId = nil }
        switch LocalServerUsePlan.make(for: server, settings: providers.settings) {
        case .select(let providerId):
            providers.selectProvider(providerId)
        case .pointBuiltIn(let providerId, let baseUrl):
            providers.settings?.setTextValue(baseUrl, forSetting: LocalServerUsePlan.baseUrlSetting(forProvider: providerId))
            providers.selectProvider(providerId)
        case .addSlot(let name, let baseUrl):
            providers.appendCustomSlot(name: name, baseUrl: baseUrl)
        }
        providers.availableModels = server.models
        let chosen = Array(server.models.prefix(Self.modelsEnabledPerServer))
        if !(await providers.commitModelSelection(chosen, makeLive: makeLive, apiService: apiService)) {
            errorMessage = providers.errorMessage
        }
    }
}
