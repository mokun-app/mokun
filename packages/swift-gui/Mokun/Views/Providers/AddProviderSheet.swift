// Views/Providers/AddProviderSheet.swift
// The Add-provider sheet: the whole catalog with a search, and the empty pane's setup page.

import SwiftUI

struct AddProviderSheet: View {
    let vm: ProvidersViewModel
    let catalog: [ProviderInfo]
    let connectedIds: Set<String>
    let onClose: () -> Void

    @State private var query = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Add provider").mokunText(.heading).foregroundStyle(MokunTheme.ink).accessibilityAddTraits(.isHeader)
                Spacer()
                Button("Close", action: onClose).buttonStyle(MokunSecondaryButtonStyle(size: .compact)).keyboardShortcut(.cancelAction)
            }
            .padding(.horizontal, 20)
            .padding(.top, 16)
            SettingsSearchField(prompt: String(localized: "Search providers…"), text: $query, focusesOnAppear: true)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
            ScrollView {
                AddProviderCatalog(vm: vm, catalog: catalog, connectedIds: connectedIds, query: query, keyLimit: nil, onMore: {}, onDone: onClose)
                    .padding(.horizontal, 20)
                    .padding(.bottom, 20)
            }
        }
        .frame(width: 560, height: 620)
        .background(MokunTheme.panelBackground)
    }
}

/// No provider is set up: the pane is the setup itself.
struct ProvidersEmptyState: View {
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel
    let catalog: [ProviderInfo]
    let onMore: () -> Void

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Connect a model to start").mokunText(.heading).foregroundStyle(MokunTheme.ink).accessibilityAddTraits(.isHeader)
                    Text("One running on this Mac, a plan you already pay for, or an API key. You can add more later.")
                        .font(MokunType.chrome(MokunType.body)).foregroundStyle(MokunTheme.inkSecondary)
                }
                LocalModelOfferView(local: local, providers: vm, place: .onboarding)
                if let apps = local.library?.otherApps {
                    OnboardingOtherAppsRow(local: local, providers: vm, apps: apps).onboardingPanel()
                }
                AddProviderCatalog(vm: vm, catalog: catalog, connectedIds: [], query: "", keyLimit: 4, onMore: onMore, onDone: {})
                Label("API keys are stored in your Keychain.", systemImage: "lock")
                    .font(MokunType.chrome(MokunType.caption)).foregroundStyle(MokunTheme.inkMuted)
            }
            .frame(maxWidth: SettingsMetrics.pageMaxWidth, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.top, 8)
            .padding(.bottom, 40)
        }
        .task { local.prepare(apiService) }
    }
}
