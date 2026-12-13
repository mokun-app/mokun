// Views/Onboarding/OnboardingModelStep.swift
// Step 2: who does the thinking. Left, servers on this Mac; right, the cloud
// providers — four of them, or the whole catalog scrolling inside its panel.
// Keys and models go through the Providers view model, the same one Settings uses.

import SwiftUI

struct OnboardingModelStep: View {
    let model: OnboardingViewModel
    let retry: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var showsAllProviders = false

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            OnboardingStepHeader(
                title: String(localized: "Choose who does the thinking"),
                subtitle: String(localized: "A model on this Mac keeps everything private. A cloud model is faster on hard tasks. You can switch any time in the composer.")
            )
            OnboardingRuntimeNotice(link: model.link, retry: retry)
            HStack(alignment: .top, spacing: 16) {
                ScrollView(.vertical, showsIndicators: false) {
                    OnboardingLocalColumn(model: model)
                }
                .frame(maxWidth: .infinity)
                cloudColumn.frame(maxWidth: .infinity)
            }
            .frame(maxHeight: .infinity, alignment: .top)
        }
        .frame(maxWidth: OnboardingMetrics.columnWidth)
        .padding(.horizontal, OnboardingMetrics.sideInset)
        .padding(.top, 8)
        .frame(maxWidth: .infinity)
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

    private var featuredProviders: [ProviderInfo] { OnboardingFeatured.cloud(cloudProviders) }

    private var cloudColumn: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(showsAllProviders ? String(localized: "All providers") : String(localized: "In the cloud"))
                    .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkSecondary)
                Spacer()
                if showsAllProviders {
                    Button("Show fewer") { toggleAll() }.buttonStyle(.plain).modifier(AccentLinkText())
                }
            }
            let rows = showsAllProviders ? cloudProviders : featuredProviders
            ScrollView(.vertical, showsIndicators: showsAllProviders) {
                LazyVStack(spacing: 0) {
                    ForEach(Array(rows.enumerated()), id: \.element.id) { index, info in
                        providerRow(info)
                        if index < rows.count - 1 {
                            Divider().overlay(MokunTheme.borderSoft).padding(.horizontal, 16)
                        }
                    }
                }
            }
            .frame(maxHeight: showsAllProviders ? .infinity : nil)
            .fixedSize(horizontal: false, vertical: !showsAllProviders)
            .onboardingPanel()
            if !showsAllProviders && cloudProviders.count > rows.count {
                Button { toggleAll() } label: {
                    HStack(spacing: 4) {
                        Text("Show all providers")
                        MokunSymbolImage(name: "chevron.down", pointSize: MokunIconSize.chevron, weight: .semibold)
                    }
                }
                .buttonStyle(.plain)
                .modifier(AccentLinkText())
            }
            OnboardingFootnote(
                systemImage: "lock",
                text: String(localized: "Keys are stored in the macOS Keychain, never in a file.")
            )
        }
    }

    private func toggleAll() {
        withAnimation(MokunMotion.standard) { showsAllProviders.toggle() }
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
                    .lineLimit(2)
            }
            Spacer(minLength: 8)
            if hasKey {
                OnboardingStatusChip(
                    text: signsIn
                        ? String(localized: "Signed in")
                        : String(localized: "Key saved", comment: "Provider has an API key")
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

private struct AccentLinkText: ViewModifier {
    func body(content: Content) -> some View {
        content
            .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
            .foregroundStyle(MokunTheme.accent)
            .focusEffectDisabled()
    }
}
