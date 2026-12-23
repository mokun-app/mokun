// Views/LocalModels/LocalModelsHost.swift
// What every place that shows Mokun's own models shares: following the downloads, the "Find models" sheet
// and the choice of a folder.

import SwiftUI

/// The offer card with its sheet, wired to the providers' settings. Shows nothing until there is an offer.
struct LocalModelOfferView: View {
    let local: LocalModelsViewModel
    let providers: ProvidersViewModel
    let place: LocalModelOfferCard.Place

    @Environment(MokunAPIService.self) private var apiService
    @State private var findsModels = false

    var body: some View {
        if let offer = local.offer(apiService) {
            LocalModelOfferCard(
                offer: offer, local: local, place: place,
                onUse: { model in Task { await providers.useLocalModel(model.id, apiService: apiService) } },
                onFindModels: { findsModels = true },
                onChooseFolder: { LocalModelsFolder.choose(local: local, providers: providers, apiService: apiService) }
            )
            .mokunSheet(isPresented: $findsModels) { FindModelsSheet(local: local) { findsModels = false } }
        }
    }
}

extension LocalModelsViewModel {
    func offer(_ apiService: MokunAPIService) -> LocalModelOffer? {
        let settings = apiService.cachedSettings
        return LocalModelOffer.make(
            status: apiService.chromeState?.localEngine,
            library: library,
            arriving: arriving,
            inUse: settings?.liveProviderId == LocalEngineChoices.providerId ? settings?.defaultModel : nil,
            prefersSmaller: prefersSmaller
        )
    }
}

enum LocalModelsFolder {
    /// Asks for the folder new models go to.
    @MainActor
    static func choose(local: LocalModelsViewModel, providers: ProvidersViewModel, apiService: MokunAPIService) {
        guard let url = MokunFolderPicker.choose(
            message: String(localized: "New models go to this folder. Models that are here already stay where they are."),
            canCreateDirectories: true
        ) else { return }
        set(url, local: local, providers: providers, apiService: apiService)
    }

    @MainActor
    static func set(_ url: URL?, local: LocalModelsViewModel, providers: ProvidersViewModel, apiService: MokunAPIService) {
        Task {
            await providers.setLocalModelsFolder(url, apiService: apiService)
            local.load(apiService)
        }
    }
}

private struct LocalModelsFollower: ViewModifier {
    let local: LocalModelsViewModel
    let providers: ProvidersViewModel

    @Environment(MokunAPIService.self) private var apiService

    func body(content: Content) -> some View {
        content
            .onChange(of: apiService.chromeState?.localEngine?.downloads ?? [], initial: true) { _, downloads in
                local.follow(downloads, apiService)
            }
            // The runtime puts an arrived model into the chat menu itself; the settings on screen follow.
            .onChange(of: apiService.chromeState?.connectedProviders) { _, _ in providers.loadSettings(apiService: apiService) }
    }
}

extension View {
    /// Keeps the library and the settings on screen in step with downloads that end.
    func followsLocalModels(_ local: LocalModelsViewModel, providers: ProvidersViewModel) -> some View {
        modifier(LocalModelsFollower(local: local, providers: providers))
    }
}
