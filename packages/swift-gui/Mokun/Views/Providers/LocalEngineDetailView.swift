// Views/Providers/LocalEngineDetailView.swift
// Settings › Providers › Mokun: the engine Mokun brings along. Its models and their downloads, what the
// loaded one takes of the memory, and where the files are kept.

import SwiftUI

struct LocalEngineDetailView: View {
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel
    let isLive: Bool

    @Environment(MokunAPIService.self) private var apiService
    @State private var findsModels = false
    /// The model whose settings are open.
    @State private var customizing: String?

    private var status: LocalEngineStatus? { apiService.chromeState?.localEngine }
    private var models: [LocalModel] { local.library?.models ?? [] }
    private var downloads: [LocalDownload] { status?.downloads ?? [] }

    var body: some View {
        if let customizing {
            LocalModelSetupPage(id: customizing, vm: vm, local: local) { self.customizing = $0 }.id(customizing)
        } else {
            overview
        }
    }

    private var overview: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                header
                if models.isEmpty, local.offer(apiService) != nil {
                    LocalModelOfferView(local: local, providers: vm, place: .settings)
                }
                if local.library == nil {
                    if local.isLoading { MokunSettingsSkeleton() }
                } else {
                    modelsSection
                    if let hint = local.library?.faster { FasterEngineNotice(hint: hint, vm: vm, local: local) }
                    LocalModelsFolderSection(vm: vm, local: local)
                    LocalEngineExpertSettings(vm: vm, local: local)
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
        .mokunSheet(isPresented: $findsModels) { FindModelsSheet(local: local) { findsModels = false } }
    }

    // MARK: - Header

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
                Spacer(minLength: 8)
                if isLive { MokunChip(tone: .accent, size: .compact) { Text("Serves this chat") } }
            }
            if let line = LocalEngineStateLine.make(status, library: local.library) {
                HStack(spacing: 8) {
                    if line.isWorking { MokunSpinner() } else { MokunStatusDot(kind: line.failed ? .failed : .done, tint: line.failed ? MokunTheme.danger : MokunTheme.success) }
                    Text(line.text)
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(line.failed ? MokunTheme.danger : MokunTheme.inkSecondary)
                        .accessibilityAddTraits(.updatesFrequently)
                    Spacer(minLength: 8)
                    if status?.phase == .ready {
                        Button("Unload") { Task { await local.unload(apiService) } }
                            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                            .help("Frees the memory. The model loads again with your next message.")
                    }
                }
            }
        }
    }

    // MARK: - Models

    private var usedBytes: Double { models.reduce(0) { $0 + $1.sizeBytes } }

    @ViewBuilder private var modelsSection: some View {
        SettingsPaneCard(title: String(localized: "Models")) {
            // Without a model the offer above already shows the download.
            if !models.isEmpty {
                ForEach(downloads) { LocalDownloadRow(download: $0, local: local) }
            }
            ForEach(models) { model in LocalModelSettingsRow(model: model, vm: vm, local: local) { customizing = model.id } }
            if models.isEmpty {
                SettingsRow(title: String(localized: "Search Hugging Face")) { findButton }
            }
            if let message = local.errorMessage { settingsNote(message) }
        } accessory: {
            if !models.isEmpty {
                HStack(spacing: 12) {
                    Text(LocalModelText.disk(usedBytes)).font(MokunType.chrome(MokunType.caption)).foregroundStyle(MokunTheme.inkMuted)
                    findButton
                }
            }
        }
    }

    private var findButton: some View {
        Button("Find models…") { findsModels = true }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
    }
}

/// The engine's state in words; nothing while no model is loaded.
struct LocalEngineStateLine: Equatable {
    let text: String
    var isWorking = false
    var failed = false

    static func make(_ status: LocalEngineStatus?, library: LocalLibrary?) -> LocalEngineStateLine? {
        guard let status else { return nil }
        let name = library?.models.first { $0.id == status.model }?.name
        switch status.phase {
        case .off, .stopping: return nil
        case .waiting, .loading:
            let text = name.map { String(localized: "Loading \($0)…", comment: "A local model is being loaded into memory") } ?? String(localized: "Loading the model…")
            return LocalEngineStateLine(text: text, isWorking: true)
        case .failed:
            let text = name.map { String(localized: "\($0) could not start.", comment: "A local model failed to load") } ?? String(localized: "The model could not start.")
            return LocalEngineStateLine(text: text, failed: true)
        case .ready:
            guard let used = status.usedMiB, let total = library?.computer.totalMiB else {
                return LocalEngineStateLine(text: String(localized: "Loaded", comment: "A local model is in memory"))
            }
            return LocalEngineStateLine(text: String(
                localized: "Loaded · using \(LocalModelText.memory(used)) of \(LocalModelText.memory(total)) memory",
                comment: "A local model is in memory; both arguments are sizes"
            ))
        }
    }
}

// MARK: - Faster engine

/// Another maker's engine that is quicker with models that are already here.
private struct FasterEngineNotice: View {
    let hint: FasterEngineHint
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel

    @Environment(MokunAPIService.self) private var apiService
    @Environment(\.openURL) private var openURL

    var body: some View {
        if let engine = hint.engines.first, let models = hint.models {
            MokunNoticeCard(tone: .info, title: String(localized: "A faster engine for some of your models"), systemImage: "bolt.fill") {
                MokunNoticeText(String(
                    localized: "\(engine.name) often answers faster with \(models.formatted(.list(type: .and))). It is an app of its own. Once it runs, it shows up under Providers.",
                    comment: "The first argument is the name of an app, the second one or more names of models"
                ))
            } trailing: {
                Button("About \(engine.name)") { openURL(engine.url) }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                MokunToolbarButton(systemImage: "xmark", help: "Not now") { hide() }
            }
        }
    }

    private func hide() {
        Task {
            await vm.hideFasterEngines(hint, apiService: apiService)
            local.load(apiService)
        }
    }
}

// MARK: - Rows

private struct LocalDownloadRow: View {
    let download: LocalDownload
    let local: LocalModelsViewModel

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(download.name).font(MokunType.chrome(MokunType.body, weight: .medium)).foregroundStyle(MokunTheme.ink).lineLimit(1)
                ProgressView(value: download.fraction).tint(MokunTheme.accent).accessibilityLabel(Text(download.name))
                Text(download.phase == .failed ? LocalModelText.failure(download) : LocalModelText.progress(download))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .monospacedDigit()
                    .foregroundStyle(download.phase == .failed ? MokunTheme.danger : MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            LocalDownloadControls(download: download, local: local)
        }
    }
}

private struct LocalModelSettingsRow: View {
    let model: LocalModel
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel
    let onCustomize: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var turnOffAsk: ProviderTurnOffAsk?
    @State private var asksToDelete = false

    private var isOn: Bool { vm.settings?.isCatalogModelEnabled(model.id, provider: LocalEngineChoices.providerId) ?? false }

    var body: some View {
        HStack(spacing: 12) {
            Toggle(isOn: Binding(get: { isOn }, set: toggle)) { Text(verbatim: model.name) }
                .labelsHidden()
                .toggleStyle(.mokunSwitch)
                .controlSize(.small)
                .help("Show in the chat menu")
                .accessibilityLabel(Text("\(model.name) in the chat menu", comment: "Switch of a local model"))
                .popover(item: $turnOffAsk, arrowEdge: .bottom) { ask in
                    ProviderTurnOffPopover(ask: ask, onKeep: { turnOffAsk = nil }, onConfirm: { confirmTurnOff(ask) })
                }
            SettingsRowText(title: model.name, detail: LocalModelText.facts(model, isCustomized: vm.settings?.localEngine?.models?[model.id]?.isAutomatic == false))
            Spacer(minLength: 8)
            if model.fit == .tooLarge { LocalModelFitLabel(fit: .tooLarge) }
            if vm.isLiveModel(model.id) {
                Text("In chat").font(MokunType.chrome(MokunType.caption, weight: .semibold)).foregroundStyle(MokunTheme.accent)
            }
            MokunToolbarMenu(help: "More") {
                Button(action: onCustomize) { Label("Customize…", systemImage: "slider.horizontal.3") }
                if model.source == .own {
                    Button(role: .destructive) { asksToDelete = true } label: { Label("Delete…", systemImage: "trash") }
                }
            }
            .accessibilityLabel(Text("More for \(model.name)", comment: "Menu of a local model"))
        }
        .frame(minHeight: MokunControlSize.row)
        .accessibilityElement(children: .contain)
        .mokunAlert("Delete \(model.name)?", action: .localModelDelete, isPresented: $asksToDelete) {
            Button("Delete", role: .destructive) { delete() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Frees \(LocalModelText.disk(model.sizeBytes)). You can download it again any time.", comment: "Deleting a local model; the argument is a size")
        }
    }

    // MARK: - Actions

    private var successor: ModelSuccessor.Pick? {
        ModelSuccessor.next(choices: apiService.chromeState?.modelChoices, settings: vm.settings) { provider, id in
            provider == LocalEngineChoices.providerId && id == model.id
        }
    }

    private func toggle(_ on: Bool) {
        if !on, vm.isLiveModel(model.id) {
            turnOffAsk = ProviderTurnOffAsk(model: model.id, successor: successor)
        } else {
            vm.toggleEnabledModel(model.id, apiService: apiService)
        }
    }

    private func confirmTurnOff(_ ask: ProviderTurnOffAsk) {
        turnOffAsk = nil
        guard let pick = ask.successor else { return }
        Task { await vm.turnOffLiveModel(provider: LocalEngineChoices.providerId, model: model.id, switchingTo: pick, apiService: apiService) }
    }

    private func delete() {
        let pick = vm.isLiveModel(model.id) ? successor : nil
        Task {
            if let pick {
                await vm.turnOffLiveModel(provider: LocalEngineChoices.providerId, model: model.id, switchingTo: pick, apiService: apiService)
            }
            await local.remove(model, apiService)
        }
    }
}

// MARK: - Folder

private struct LocalModelsFolderSection: View {
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        if let library = local.library {
            settingsSection(String(localized: "Where models are kept")) {
                SettingsRow(title: String(localized: "Mokun models", comment: "Folder of the models Mokun downloaded"), detail: LocalModelText.place(library.folder)) {
                    HStack(spacing: 8) {
                        if library.folder.chosen {
                            MokunToolbarButton(systemImage: "arrow.uturn.backward", help: "Use Mokun's own folder again") {
                                LocalModelsFolder.set(nil, local: local, providers: vm, apiService: apiService)
                            }
                        }
                        Button("Change…") { LocalModelsFolder.choose(local: local, providers: vm, apiService: apiService) }
                            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    }
                }
                if !library.otherApps.isEmpty {
                    SettingsToggleRow(
                        title: LocalModelText.alsoUse(library.otherApps),
                        detail: LocalModelText.noSecondCopy(library.otherApps),
                        isOn: Binding(get: { vm.settings?.localEngine?.useOtherAppsModels == true }, set: useOtherApps)
                    )
                }
            }
        }
    }

    private func useOtherApps(_ on: Bool) {
        Task {
            await vm.setUsesOtherAppsModels(on, apiService: apiService)
            local.load(apiService)
        }
    }
}
