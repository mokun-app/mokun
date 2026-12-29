// Views/Onboarding/OnboardingModelStep.swift
// Step 2: who does the thinking. A server found on this Mac leads as a hero card, else the model Mokun suggests
// for its own engine; below, always in this order, the other servers beside the cloud providers — two of
// them, or the whole catalog scrolling inside its card. Keys and models go through the Providers view
// model, the same one Settings uses.

import SwiftUI

struct OnboardingModelStep: View {
    let model: OnboardingViewModel
    let retry: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State var showsAllProviders = false

    var body: some View {
        VStack(alignment: .leading, spacing: OnboardingMetrics.blockGap) {
            OnboardingStepHeader(
                title: String(localized: "Choose who does the thinking"),
                subtitle: String(localized: "Private on this Mac, or faster in the cloud. You can switch any time in the composer.")
            )
            OnboardingRuntimeNotice(link: model.link, retry: retry)
            if let hero {
                OnboardingLocalHero(model: model, server: hero)
            } else {
                LocalModelOfferView(local: model.localModels, providers: model.providers, place: .onboarding)
            }
            HStack(alignment: .top, spacing: 16) {
                OnboardingLocalColumn(model: model, heroId: hero?.id, ownEngineRow: hero == nil ? nil : offer, hasCardAbove: hero != nil || offer != nil)
                cloudColumn
            }
            // The cards above keep their height; the columns share what is left.
            .layoutPriority(-1)
        }
        .onboardingContentArea()
        .task(id: model.link) {
            guard model.link == .ready else { return }
            model.providers.loadSettings(apiService: apiService)
            if cloudProviders.contains(where: \.usesChatgptPlanSignIn) {
                await model.providers.chatgptPlan.refresh(api: apiService)
            }
            await model.localServers.watch(apiService: apiService)
        }
    }

    // MARK: - On this Mac

    private var offer: LocalModelOffer? { model.localModels.offer(apiService) }

    /// The running server that leads; Mokun's own engine takes its place once it was chosen or has a model.
    private var hero: DiscoveredLocalServer? {
        switch offer {
        case .downloading, .installed(_, isInUse: true): return nil
        default: return model.prefersOwnEngine ? nil : OnboardingFeatured.hero(model.localServers.servers)
        }
    }

    // MARK: - Cloud

    private var cloudProviders: [ProviderInfo] {
        apiService.cachedProviderCatalog.filter { !$0.isLocal && !$0.id.hasPrefix("custom") }
    }

    private var shownProviders: [ProviderInfo] {
        let featured = OnboardingFeatured.cloud(cloudProviders)
        guard showsAllProviders else { return featured }
        return featured + cloudProviders.filter { provider in !featured.contains { $0.id == provider.id } }
    }

    private var cloudColumn: some View {
        OnboardingListCard(title: String(localized: "In the cloud")) {
            ForEach(shownProviders) { providerRow($0) }
        } footer: {
            if cloudProviders.count > OnboardingFeatured.cloud(cloudProviders).count {
                OnboardingListButton(
                    title: showsAllProviders
                        ? String(localized: "Show fewer")
                        : String(localized: "All \(cloudProviders.count) providers", comment: "Onboarding: expands the full provider list; the argument is its size"),
                    isExpanded: showsAllProviders
                ) {
                    withAnimation(MokunMotion.standard) { showsAllProviders.toggle() }
                }
            }
        }
        // The catalog comes with the runtime: until then the column keeps its place without a bare title.
        .opacity(cloudProviders.isEmpty ? 0 : 1)
        .accessibilityHidden(cloudProviders.isEmpty)
    }

    private func providerRow(_ info: ProviderInfo) -> some View {
        let signsIn = info.usesChatgptPlanSignIn
        let hasKey = signsIn
            ? model.providers.chatgptPlan.canFetchModels
            : apiService.cachedSettings?.hasApiKey(forProvider: info.id) ?? false
        return OnboardingColumnRow(title: info.name, detail: info.description, isHighlighted: hasKey) {
            ProviderIconView(icon: ProviderIcon.resolve(providerId: info.id), size: MokunIconSize.prominent, isActive: true)
        } trailing: {
            HStack(spacing: 12) {
                if hasKey {
                    OnboardingStatusChip(
                        text: signsIn ? String(localized: "Signed in") : String(localized: "Key saved", comment: "Provider has an API key")
                    )
                }
                OnboardingRowButton(title: hasKey ? String(localized: "Edit") : signsIn ? String(localized: "Sign in") : String(localized: "Add key")) {
                    model.keyRequest = ProviderDef(info: info)
                }
                .disabled(model.link != .ready)
            }
        }
    }
}
