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
                onChooseFolder: { LocalModelsFolder.choose(for: .downloads, local: local, providers: providers, apiService: apiService) }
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
    /// Asks for a folder and says what will happen with it.
    @MainActor
    static func choose(
        for use: LocalModelFolderUse,
        local: LocalModelsViewModel,
        providers: ProvidersViewModel,
        apiService: MokunAPIService,
        then done: @escaping @MainActor () -> Void = {}
    ) {
        let message = use == .downloads
            ? String(localized: "New models go to this folder. Models that are here already stay where they are.")
            : String(localized: "Mokun lists the models in this folder. The files stay where they are.")
        guard let url = MokunFolderPicker.choose(message: message, canCreateDirectories: use == .downloads) else { return }
        set(url.path, as: use, local: local, providers: providers, apiService: apiService, then: done)
    }

    @MainActor
    static func set(
        _ path: String,
        as use: LocalModelFolderUse,
        local: LocalModelsViewModel,
        providers: ProvidersViewModel,
        apiService: MokunAPIService,
        then done: @escaping @MainActor () -> Void = {}
    ) {
        Task {
            await local.useFolder(path, as: use, apiService)
            // The runtime saved the folder itself; the settings on screen follow, so a later save keeps it.
            providers.loadSettings(apiService: apiService)
            if local.errorMessage == nil { done() }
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
            .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in local.lookAgain(apiService) }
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
