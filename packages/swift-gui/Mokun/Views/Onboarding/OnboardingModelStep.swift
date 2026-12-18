// Views/Onboarding/OnboardingModelStep.swift
// Step 2: who does the thinking. The server found on this Mac leads as a hero card; below, the other
// servers beside the cloud providers — two of them, or the whole catalog scrolling inside the content
// area. Keys and models go through the Providers view model, the same one Settings uses.

import SwiftUI

struct OnboardingModelStep: View {
    let model: OnboardingViewModel
    let retry: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var showsAllProviders = false

    var body: some View {
        VStack(alignment: .leading, spacing: OnboardingMetrics.blockGap) {
            OnboardingStepHeader(
                title: String(localized: "Choose who does the thinking"),
                subtitle: String(localized: "Private on this Mac, or faster in the cloud. You can switch any time in the composer.")
            )
            OnboardingRuntimeNotice(link: model.link, retry: retry)
            ScrollView(.vertical, showsIndicators: showsAllProviders) {
                VStack(alignment: .leading, spacing: OnboardingMetrics.blockGap) {
                    if let hero = OnboardingFeatured.hero(model.localServers.servers) {
                        OnboardingLocalHero(model: model, server: hero)
                    }
                    HStack(alignment: .top, spacing: 16) {
                        OnboardingLocalColumn(model: model, heroId: OnboardingFeatured.hero(model.localServers.servers)?.id)
                            .frame(maxWidth: .infinity)
                        cloudColumn.frame(maxWidth: .infinity)
                    }
                    allProvidersLink
                }
                .padding(.vertical, 4)
            }
            .scrollClipDisabled()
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
        VStack(alignment: .leading, spacing: 8) {
            Text("In the cloud")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
            let rows = shownProviders
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.element.id) { index, info in
                    providerRow(info)
                    if index < rows.count - 1 { MokunDivider().padding(.horizontal, 16) }
                }
            }
            .onboardingPanel()
        }
    }

    @ViewBuilder
    private var allProvidersLink: some View {
        if cloudProviders.count > OnboardingFeatured.cloud(cloudProviders).count {
            HStack {
                Spacer()
                Button {
                    withAnimation(MokunMotion.standard) { showsAllProviders.toggle() }
                } label: {
                    HStack(spacing: 4) {
                        Text(showsAllProviders
                             ? String(localized: "Show fewer")
                             : String(localized: "All \(cloudProviders.count) providers", comment: "Onboarding: expands the full provider list; the argument is its size"))
                        MokunSymbolImage(name: showsAllProviders ? "chevron.up" : "chevron.down", pointSize: MokunIconSize.chevron, weight: .semibold)
                    }
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                }
                .buttonStyle(.plain)
                .focusEffectDisabled()
            }
        }
    }

    private func providerRow(_ info: ProviderInfo) -> some View {
        let signsIn = info.usesChatgptPlanSignIn
        let hasKey = signsIn
            ? model.providers.chatgptPlan.canFetchModels
            : apiService.cachedSettings?.hasApiKey(forProvider: info.id) ?? false
        return HStack(spacing: 12) {
            OnboardingLogoTile(isHighlighted: hasKey) {
                ProviderIconView(icon: ProviderIcon.resolve(providerId: info.id), size: MokunIconSize.prominent, isActive: true)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(info.name)
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                Text(info.description)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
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
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }
}
