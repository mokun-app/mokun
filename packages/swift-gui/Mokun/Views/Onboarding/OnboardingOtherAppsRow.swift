// Views/Onboarding/OnboardingOtherAppsRow.swift
// Model step and the empty Settings › Providers: models that are on this Mac already, in another app's folder or
// one the user names. Mokun's own engine runs them from where they are, without a second copy.

import SwiftUI

struct OnboardingOtherAppsRow: View {
    let local: LocalModelsViewModel
    let providers: ProvidersViewModel
    let apps: [LocalLibrary.OtherApp]

    @Environment(MokunAPIService.self) private var apiService
    @State private var isChoosing = false

    private var found: [LocalModel] { local.library?.models.filter { $0.source != .own } ?? [] }

    private var addedFolders: Int { local.library?.folders.filter { !$0.standard }.count ?? 0 }
    private var addedModels: Int { found.filter { $0.source == .folder }.count }
    /// Nothing to choose from yet: the row asks for a folder.
    private var isEmpty: Bool { apps.isEmpty && addedFolders == 0 }

    private var detail: String {
        if let inUse { return inUse.name }
        if addedModels > 0 { return LocalModelText.noSecondCopy(addedModels + apps.reduce(0) { $0 + $1.models }) }
        return apps.isEmpty ? String(localized: "Name the folder they are in") : LocalModelText.whereFound(apps)
    }

    private var inUse: LocalModel? {
        guard let settings = apiService.cachedSettings, settings.liveProviderId == LocalEngineChoices.providerId else { return nil }
        return found.first { $0.id == settings.defaultModel }
    }

    var body: some View {
        OnboardingColumnRow(
            title: String(localized: "Models you already have"),
            detail: detail
        ) {
            MokunSymbolImage(name: "internaldrive", pointSize: MokunIconSize.toolbar, weight: .medium)
                .foregroundStyle(MokunTheme.inkSecondary)
        } trailing: {
            HStack(spacing: 12) {
                if inUse != nil {
                    OnboardingStatusChip(text: String(localized: "In use", comment: "Local server is the live provider"))
                }
                OnboardingRowButton(title: isEmpty ? String(localized: "Add folder…") : String(localized: "Choose…"), action: isEmpty ? addFolder : choose)
                    .popover(isPresented: $isChoosing, arrowEdge: .bottom) { list }
            }
        }
    }

    private func choose() {
        isChoosing = true
        guard !apps.isEmpty, apiService.cachedSettings?.localEngine?.useOtherAppsModels != true else { return }
        Task {
            await providers.setUsesOtherAppsModels(true, apiService: apiService)
            local.load(apiService)
        }
    }

    private func addFolder() {
        isChoosing = false
        LocalModelsFolder.choose(for: .search, local: local, providers: providers, apiService: apiService) { isChoosing = true }
    }

    // MARK: - List

    private var list: some View {
        VStack(alignment: .leading, spacing: 0) {
            models
            MokunDivider()
            Button("Add folder…", action: addFolder)
                .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
                .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                .foregroundStyle(MokunTheme.accent)
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
        }
        .frame(width: 380)
    }

    private var models: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 2) {
                if found.isEmpty {
                    HStack(spacing: 10) {
                        if local.isLoading { MokunSpinner() }
                        Text(local.isLoading ? String(localized: "Reading the models…") : String(localized: "No models found"))
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    .padding(12)
                }
                ForEach(found) { row($0) }
            }
            .padding(8)
        }
        .mokunScrollCue()
        .frame(maxHeight: 280)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func row(_ found: LocalModel) -> some View {
        Button {
            isChoosing = false
            Task { await providers.useLocalModel(found.id, apiService: apiService) }
        } label: {
            HStack(spacing: 10) {
                SettingsRowText(title: found.name, detail: LocalModelText.facts(found))
                Spacer(minLength: 8)
                if found.fit == .tooLarge { LocalModelFitLabel(fit: .tooLarge) }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.row))
    }
}

/// One row of the model step's columns: a logo tile, a name with a line under it, and what can be done.
struct OnboardingColumnRow<Logo: View, Trailing: View>: View {
    let title: String
    let detail: String
    var isHighlighted = false
    @ViewBuilder let logo: () -> Logo
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 12) {
            OnboardingLogoTile(isHighlighted: isHighlighted) { logo() }
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                Text(detail)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            trailing()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .accessibilityElement(children: .contain)
    }
}
