// Views/Providers/LocalEngineDetailView.swift
// Settings › Providers › Mokun: the models on this Mac and their downloads. Where the files are kept and
// which engine runs them is a page of its own behind the last row.

import SwiftUI

struct LocalEngineDetailView: View {
    /// What stands in place of the list.
    enum Page: Hashable {
        case setup(String)
        case folders
    }

    let vm: ProvidersViewModel
    let local: LocalModelsViewModel

    @Environment(MokunAPIService.self) private var apiService
    @State private var findsModels = false
    @State private var page: Page?

    init(vm: ProvidersViewModel, local: LocalModelsViewModel, page: Page? = nil) {
        self.vm = vm
        self.local = local
        _page = State(initialValue: page)
    }

    private var status: LocalEngineStatus? { apiService.chromeState?.localEngine }
    private var models: [LocalModel] { local.library?.models ?? [] }
    private var downloads: [LocalDownload] { status?.downloads ?? [] }

    var body: some View {
        switch page {
        case .setup(let id): LocalModelSetupPage(id: id, vm: vm, local: local) { page = $0.map(Page.setup) }.id(id)
        case .folders: LocalEngineFoldersPage(vm: vm, local: local) { page = nil }
        case nil: overview
        }
    }

    private var overview: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                header
                if models.isEmpty, local.offer(apiService) != nil {
                    LocalModelOfferView(local: local, providers: vm, place: .settings)
                }
                if let library = local.library {
                    VStack(alignment: .leading, spacing: 10) {
                        modelsSection
                        if let hint = library.faster { FasterEngineLine(hint: hint, vm: vm, local: local) }
                    }
                    SettingsCard { LocalEngineFoldersRow(library: library) { page = .folders } }
                } else if local.isLoading {
                    MokunSettingsSkeleton()
                } else if let message = local.loadError {
                    VStack(alignment: .leading, spacing: 10) {
                        MokunNoticeCard(tone: .danger) { MokunNoticeText(message) }
                        Button("Try again") { local.prepare(apiService) }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    }
                }
            }
            .frame(maxWidth: SettingsMetrics.pageMaxWidth, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.top, 8)
            .padding(.bottom, 40)
        }
        .accessibilityElement(children: .contain)
        .task {
            // The page can show without a click on its row; the switches write to the edited provider.
            if vm.editingProviderId != LocalEngineChoices.providerId { vm.selectProvider(LocalEngineChoices.providerId) }
            local.prepare(apiService)
        }
        .task(id: makers) { await local.makers.learn(makers, apiService) }
        .mokunSheet(isPresented: $findsModels) { FindModelsSheet(local: local) { findsModels = false } }
    }

    private var makers: [String] { models.map(\.maker) + downloads.map(\.maker) }

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 12) {
                ProviderIconView(icon: ProviderIcon.resolve(providerId: LocalEngineChoices.providerId), size: MokunIconSize.display, isActive: true)
                    .frame(width: MokunTileSize.xl, height: MokunTileSize.xl)
                    .background(MokunTheme.panelMuted, in: RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: "Mokun").mokunText(.heading).foregroundStyle(MokunTheme.ink).accessibilityAddTraits(.isHeader)
                    Text("Runs on this Mac · powered by llama.cpp")
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
            }
            // The state stands on the model's row; one whose files are gone has none.
            if let status, local.library != nil || !local.isLoading, !models.contains(where: { $0.id == status.model }), let line = LocalEngineStateLine.make(status, library: local.library) {
                LocalEngineStateText(line: line)
            }
        }
    }

    private var modelsSection: some View {
        SettingsPaneCard(title: String(localized: "Models")) {
            // Without a model the offer above already shows the first download.
            let listed = Array(downloads.dropFirst(models.isEmpty ? 1 : 0))
            ForEach(listed) { LocalDownloadRow(download: $0, local: local) }
            ForEach(models) { model in
                LocalModelSettingsRow(
                    model: model,
                    state: status?.model == model.id ? LocalEngineStateLine.make(status, library: local.library) : nil,
                    vm: vm, local: local
                ) { page = .setup(model.id) }
            }
            if models.isEmpty, listed.isEmpty {
                Text("No models yet")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(minHeight: MokunControlSize.row)
            }
            if let message = local.errorMessage { settingsNote(message) }
        } accessory: {
            Button("Find models…") { findsModels = true }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
    }
}

// MARK: - Faster engine

/// Another maker's engine that is quicker with models that are already here.
private struct FasterEngineLine: View {
    let hint: FasterEngineHint
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        if let engine = hint.engines.first, let models = hint.models {
            HStack(spacing: 8) {
                MokunSymbolImage(name: "bolt", pointSize: MokunIconSize.inline, weight: .medium)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
                Text("\(engine.name) often answers faster with \(models.formatted(.list(type: .and))).", comment: "The first argument is the name of an app, the second one or more names of models")
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 8)
                Link(destination: engine.url) { Text("About \(engine.name)").fontWeight(.semibold).foregroundStyle(MokunTheme.accent).fixedSize() }
                MokunToolbarButton(systemImage: "xmark", help: "Not now") { hide() }
            }
            .font(MokunType.chrome(MokunType.bodySmall))
            .padding(.leading, 4)
        }
    }

    private func hide() {
        Task {
            await vm.hideFasterEngines(hint, apiService: apiService)
            local.load(apiService)
        }
    }
}
