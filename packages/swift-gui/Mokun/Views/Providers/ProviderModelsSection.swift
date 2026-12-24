// Views/Providers/ProviderModelsSection.swift
// The "Models" group of a provider's detail: a switch per model (= in the chat menu), the one reload, a filter
// and a search once there are more than a handful. A provider whose key is gone keeps its checked models, paused.

import SwiftUI

struct ProviderModelsSection: View {
    let vm: ProvidersViewModel
    let def: ProviderDef
    let credential: ConnectedProviderRow.Credential
    let choices: [WireModelChoice]

    @Environment(MokunAPIService.self) private var apiService
    @Environment(\.providersNarrow) private var narrow
    @State private var showsAll = false
    @State private var turnOffAsk: ProviderTurnOffAsk?
    @FocusState private var searchFocused: Bool

    private var enabled: [EnabledProviderModel] { vm.settings?.shownEnabledModels.filter { $0.provider == def.id } ?? [] }

    private var items: [ProviderModelItem] {
        ProviderModelList.items(available: vm.availableModels, enabled: enabled, choices: choices)
    }

    private var isPaused: Bool { credential.pausesModels }
    private var needsFilter: Bool { items.count > ProviderModelList.searchThreshold }
    private var onlyChecked: Bool { needsFilter && !showsAll && !enabled.isEmpty }
    private var canListModels: Bool { !isPaused && (!def.usesChatgptPlanSignIn || vm.chatgptPlan.canFetchModels) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            if isPaused, !enabled.isEmpty { pausedNote }
            else if canListModels, enabled.isEmpty, !items.isEmpty { chooseCallout }
            if items.isEmpty {
                emptyState
            } else {
                if needsFilter { filterBar }
                let shown = ProviderModelList.filtered(items, onlyChecked: onlyChecked, query: vm.modelSearch)
                if shown.isEmpty {
                    MokunEmptyState(compact: "No models match your search.")
                } else {
                    LazyVStack(spacing: 0) {
                        ForEach(shown) { item in row(item) }
                    }
                }
            }
            if def.notice == "opencodego_models", let note = ProviderFieldText.notice(def.notice) {
                Text(note).font(MokunType.chrome(MokunType.bodySmall)).foregroundStyle(MokunTheme.inkSecondary).fixedSize(horizontal: false, vertical: true)
            }
        }
        .task(id: def.id) { if canListModels, vm.availableModels.count <= 1 { vm.refreshModels(apiService: apiService) } }
        .background { searchShortcut }
    }

    // MARK: - Header

    private var header: some View {
        HStack(spacing: 8) {
            Text("Models").mokunTier(.section).accessibilityAddTraits(.isHeader)
            Text(summary).font(MokunType.chrome(MokunType.caption)).foregroundStyle(MokunTheme.inkMuted)
            Spacer(minLength: 0)
            if vm.isLoadingModels {
                MokunSpinner().frame(width: MokunControlSize.toolbarButton, height: MokunControlSize.toolbarButton)
            } else {
                MokunToolbarButton(systemImage: "arrow.clockwise", help: "Refresh model list") { vm.refreshModels(apiService: apiService) }
                    .disabled(!canListModels)
            }
        }
    }

    /// The list beside the detail already counts the models in the chat menu; only a narrow page has to say it.
    private var summary: String {
        let loaded = choices.filter { $0.loaded == true }.count
        return [
            narrow ? String(localized: "\(enabled.count) in the chat menu") : nil,
            def.isLocal && loaded > 0 ? String(localized: "\(loaded) loaded on the server") : nil
        ].compactMap(\.self).joined(separator: " · ")
    }

    // MARK: - States

    private var pausedNote: some View {
        MokunNoticeCard(tone: .warning, title: ProviderStatusText.pausedCount(enabled.count)) {
            MokunNoticeText(String(localized: "Paused models stay in your list and come back by themselves once a working key is saved. In the chat menu they show greyed out with “Needs key”."))
        }
    }

    private var chooseCallout: some View {
        MokunNoticeCard(tone: .info, title: String(localized: "Choose at least one model"), systemImage: "checkmark.circle") {
            MokunNoticeText(String(localized: "\(def.name) shows up in the chat menu once a model is on."))
        }
    }

    @ViewBuilder private var emptyState: some View {
        if vm.isLoadingModels {
            HStack { MokunSpinner(); Text("Loading models…").foregroundStyle(MokunTheme.inkSecondary) }
                .font(MokunType.chrome(MokunType.body))
        } else if canListModels {
            Text("No models listed yet. Reload to ask the provider again.")
                .font(MokunType.chrome(MokunType.body)).foregroundStyle(MokunTheme.inkSecondary)
        } else {
            VStack(alignment: .leading, spacing: 2) {
                Text(isPaused ? LocalizedStringKey("Models appear once the key works") : LocalizedStringKey("Models appear once you are connected")).font(MokunType.chrome(MokunType.body, weight: .medium)).foregroundStyle(MokunTheme.ink)
                Text("Then you pick which of them show up in the chat menu.").font(MokunType.chrome(MokunType.bodySmall)).foregroundStyle(MokunTheme.inkSecondary)
            }
        }
    }

    // MARK: - Filter and search

    private var filterBar: some View {
        HStack(spacing: 12) {
            MokunSegmentedControl(
                segments: [
                    MokunSegmentedControl<Bool>.Segment(value: false, title: "In chat menu · \(enabled.count)", help: "In chat menu · \(enabled.count)"),
                    MokunSegmentedControl<Bool>.Segment(value: true, title: "All · \(items.count)", help: "All · \(items.count)")
                ],
                selection: showsAll || enabled.isEmpty,
                scale: .inline
            ) { showsAll = $0 }
            SettingsSearchField(prompt: String(localized: "Search models…"), text: Binding(get: { vm.modelSearch }, set: { vm.modelSearch = $0 }))
                .focused($searchFocused)
        }
    }

    /// ⌘F reaches the search once it is there.
    @ViewBuilder private var searchShortcut: some View {
        if needsFilter {
            Button("Search models…") { searchFocused = true }
                .keyboardShortcut("f", modifiers: .command)
                .opacity(MokunOpacity.hitTarget)
                .accessibilityHidden(true)
        }
    }

    // MARK: - Rows

    private func row(_ item: ProviderModelItem) -> some View {
        ProviderModelRow(
            item: item,
            isLive: vm.isLiveModel(item.model),
            isPaused: isPaused && item.isEnabled,
            askTurnOff: turnOffAsk?.model == item.model ? turnOffAsk : nil,
            onToggle: { turnOn in toggle(item, turnOn: turnOn) },
            onKeepOn: { turnOffAsk = nil },
            onTurnOffAndSwitch: { confirmTurnOff(item) },
            onSaveLimits: { context, output, ref in
                vm.setModelOverrides(item.model, contextTokens: context, outputTokens: output, ref: ref, apiService: apiService)
            }
        )
    }

    private func successor(leaving item: ProviderModelItem) -> ModelSuccessor.Pick? {
        ModelSuccessor.next(choices: apiService.chromeState?.modelChoices, settings: vm.settings) { provider, model in
            provider == def.id && model == item.model
        }
    }

    private func toggle(_ item: ProviderModelItem, turnOn: Bool) {
        if !turnOn, vm.isLiveModel(item.model) {
            turnOffAsk = ProviderTurnOffAsk(model: item.model, successor: successor(leaving: item))
            return
        }
        vm.toggleEnabledModel(item.model, apiService: apiService)
    }

    private func confirmTurnOff(_ item: ProviderModelItem) {
        guard let pick = turnOffAsk?.successor else { return }
        turnOffAsk = nil
        Task { await vm.turnOffLiveModel(provider: def.id, model: item.model, switchingTo: pick, apiService: apiService) }
    }
}
