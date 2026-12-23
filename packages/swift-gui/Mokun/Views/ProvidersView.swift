// Views/ProvidersView.swift
// Settings › Providers: a source list (All models, the connected providers) and the detail of its selection.
// Narrow, the two levels stack: the list, then a detail with a way back. No provider yet: the pane is the setup.

import SwiftUI

struct ProvidersView: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var vm = ProvidersViewModel()
    @State private var localModels = LocalModelsViewModel()
    @State private var showsAdd = false
    @State private var removeTarget: ProviderDef?
    @State private var narrowShowsDetail = false
    @State private var detailFocusTick = 0
    @FocusState private var listFocused: Bool

    /// Below this width the label column and the list column no longer fit beside each other.
    private static let narrowWidth: CGFloat = 640

    // MARK: - Data

    private var rows: [ProviderSourceRow] {
        let state = apiService.chromeState
        return ProviderSourceRows.rows(
            connected: state?.connectedProviders ?? [],
            pending: vm.pendingProviderIds,
            settings: vm.settings,
            catalog: apiService.cachedProviderCatalog,
            status: state?.providerCatalogStatus ?? [],
            hasOwnEngine: state?.localEngine != nil
        )
    }

    private func selection(in rows: [ProviderSourceRow]) -> ProviderSelection {
        if vm.showsAllModels { return .allModels }
        if rows.contains(where: { $0.id == vm.editingProviderId }) { return .provider(vm.editingProviderId) }
        return rows.first.map { .provider($0.id) } ?? .allModels
    }

    private func definition(_ id: String) -> ProviderDef {
        if let info = apiService.cachedProviderCatalog.first(where: { $0.id == id }) { return ProviderDef(info: info) }
        let slot = id.hasPrefix("custom:") ? vm.settings?.customProviders.first { "custom:\($0.id)" == id } : nil
        return ProviderDef(
            id: id, name: slot?.displayName ?? ProviderLabels.label(for: id), icon: .system(MokunSymbol.tools), isLocal: false,
            requiresApiKey: false, defaultBaseUrl: slot?.baseUrl ?? "", docsUrl: nil
        )
    }

    private func description(_ def: ProviderDef) -> String {
        let text = apiService.cachedProviderCatalog.first { $0.id == def.id }?.description ?? ""
        return text.isEmpty ? String(localized: "OpenAI-compatible endpoint") : text
    }

    private func choices(for id: String) -> [WireModelChoice] {
        apiService.chromeState?.modelChoices?.filter { $0.provider == id } ?? []
    }

    // MARK: - Body

    var body: some View {
        Group {
            if vm.settings == nil || apiService.chromeState?.connectedProviders == nil {
                unavailable
            } else if !ProviderSourceRows.hasProvider(rows) {
                ProvidersEmptyState(vm: vm, local: localModels, catalog: apiService.cachedProviderCatalog) { showsAdd = true }
            } else {
                GeometryReader { geometry in
                    layout(rows: rows, narrow: geometry.size.width < Self.narrowWidth)
                }
            }
        }
        .task {
            vm.loadSettings(apiService: apiService)
            apiService.revalidateProviderCatalogs()
            vm.listLocalModels(apiService: apiService)
        }
        .onChange(of: vm.editingProviderId) { _, _ in vm.listLocalModels(apiService: apiService) }
        // Retry when the runtime connects — covers a view that appeared before the runtime was ready.
        .onChange(of: apiService.isConnected) { _, connected in
            if connected { vm.loadSettings(apiService: apiService) }
        }
        .onChange(of: vm.chatgptPlan.status.state) { old, new in
            if old == .signingIn, new == .signedIn, definition(vm.editingProviderId).usesChatgptPlanSignIn {
                vm.testConnection(apiService: apiService)
            }
        }
        .onChange(of: appState.providersTarget, initial: true) { _, _ in applyTarget() }
        .onChange(of: vm.settings == nil) { _, _ in applyTarget() }
        .followsLocalModels(localModels, providers: vm)
        .onDisappear {
            vm.cancelPendingWork()
            localModels.cancelPendingWork()
        }
        .mokunSheet(isPresented: $showsAdd) {
            AddProviderSheet(
                vm: vm, catalog: apiService.cachedProviderCatalog, connectedIds: Set(rows.map(\.id)),
                onClose: { showsAdd = false }
            )
        }
        .mokunAlert(
            "Remove \(removeTarget?.name ?? "")?", action: .providerRemove,
            isPresented: Binding(get: { removeTarget != nil }, set: { if !$0 { removeTarget = nil } }),
            presenting: removeTarget,
            actions: { def in
                Button("Remove", role: .destructive) { remove(def) }
                Button("Cancel", role: .cancel) {}
            },
            message: { def in Text(verbatim: removeMessage(def)) }
        )
    }

    @ViewBuilder private var unavailable: some View {
        if vm.isLoading || (vm.settings != nil && apiService.isConnected) {
            MokunSettingsSkeleton()
        } else {
            MokunEmptyState(
                title: "Waiting for the Mokun runtime",
                message: "Providers are stored by the runtime, so this page needs it. It reconnects by itself; your keys and models are safe.",
                systemImage: "wifi.slash"
            ) {
                Button("Try now") { vm.loadSettings(apiService: apiService) }.buttonStyle(MokunSecondaryButtonStyle())
            }
        }
    }

    // MARK: - Layout

    @ViewBuilder
    private func layout(rows: [ProviderSourceRow], narrow: Bool) -> some View {
        let selected = selection(in: rows)
        if narrow {
            if narrowShowsDetail {
                VStack(alignment: .leading, spacing: 0) {
                    Button { narrowShowsDetail = false } label: {
                        Label("Providers", systemImage: "chevron.left").font(MokunType.chrome(MokunType.label, weight: .medium))
                    }
                    .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
                    .foregroundStyle(MokunTheme.accent)
                    .padding(.horizontal, ShellModalMetrics.contentInset)
                    .padding(.vertical, 6)
                    detail(selected, rows: rows, narrow: true)
                }
            } else {
                list(rows, selected: selected, narrow: true)
            }
        } else {
            HStack(spacing: 0) {
                list(rows, selected: selected, narrow: false)
                Rectangle().fill(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed)).frame(width: 1).accessibilityHidden(true)
                detail(selected, rows: rows, narrow: false)
            }
        }
    }

    private func list(_ rows: [ProviderSourceRow], selected: ProviderSelection, narrow: Bool) -> some View {
        ProviderSourceList(
            rows: rows,
            allModelsCount: vm.settings?.shownEnabledModels.count ?? 0,
            selection: selected,
            onSelect: { select($0, narrow: narrow) },
            onAdd: { showsAdd = true },
            onEnterDetail: {
                if narrow { narrowShowsDetail = true }
                detailFocusTick += 1
            },
            // Mokun's own engine stays; its models go one by one.
            onRemove: { id in if id != LocalEngineChoices.providerId { removeTarget = definition(id) } },
            isFocused: $listFocused,
            fixedWidth: narrow ? nil : ProviderListMetrics.width
        )
    }

    @ViewBuilder
    private func detail(_ selected: ProviderSelection, rows: [ProviderSourceRow], narrow: Bool) -> some View {
        VStack(spacing: 0) {
            if let message = failure(selected, rows: rows) { failureNotice(message) }
            switch selected {
            case .allModels:
                AllModelsDetailView(
                    vm: vm,
                    groups: vm.settings?.catalogGroups(catalog: apiService.cachedProviderCatalog, hiding: apiService.chromeState?.unavailableModels ?? []) ?? [],
                    rows: rows,
                    liveModel: vm.settings.map { ($0.liveProviderId, $0.defaultModel) },
                    onOpenProvider: { select(.provider($0), narrow: narrow) }
                )
            case .provider(LocalEngineChoices.providerId):
                LocalEngineDetailView(vm: vm, local: localModels)
            case .provider(let id):
                let def = definition(id)
                ProviderDetailView(
                    vm: vm, def: def, row: rows.first { $0.id == id }, description: description(def),
                    choices: choices(for: id), onRemove: { removeTarget = def }
                )
            }
        }
        .environment(\.providersNarrow, narrow)
        .environment(\.providerDetailFocusTick, detailFocusTick)
        .environment(\.providerOpenField, vm.openField)
        .onExitCommand { listFocused = true }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // MARK: - Failures

    /// Why the last change or check did not work, unless the provider's own page says it already.
    private func failure(_ selected: ProviderSelection, rows: [ProviderSourceRow]) -> String? {
        guard case .provider(let id) = selected, let row = rows.first(where: { $0.id == id }) else { return vm.errorMessage }
        let isSaid = vm.testResult?.success == false && (row.credential == .rejected || row.catalog?.state == .unreachable)
        return isSaid ? nil : vm.errorMessage
    }

    private func failureNotice(_ message: String) -> some View {
        MokunNoticeCard(tone: .danger) {
            MokunNoticeText(message)
        } trailing: {
            MokunToolbarButton(systemImage: "xmark", help: "Dismiss") { vm.errorMessage = nil }
        }
        .padding(.horizontal, ShellModalMetrics.contentInset)
        .padding(.vertical, 8)
    }

    // MARK: - Actions

    private func select(_ item: ProviderSelection, narrow: Bool) {
        switch item {
        case .allModels: vm.showAllModels()
        case .provider(let id): if vm.showsAllModels || vm.editingProviderId != id { vm.selectProvider(id) }
        }
        if narrow { narrowShowsDetail = true }
    }

    /// Takes the row another surface asked for (the chat model menu, the composer warning, settings search) once.
    private func applyTarget() {
        guard let target = appState.providersTarget, vm.settings != nil else { return }
        appState.providersTarget = nil
        switch target {
        case .allModels: vm.showAllModels()
        case .provider(let id): vm.selectProvider(id)
        case .addProvider: showsAdd = true
        }
        narrowShowsDetail = target != .addProvider
    }

    private func removeMessage(_ def: ProviderDef) -> String {
        let row = rows.first { $0.id == def.id }
        return ProviderRemoveCopy.message(
            modelCount: row?.modelCount ?? 0, servesChats: row?.isLive == true, successor: successor(leaving: def.id)
        )
    }

    private func successor(leaving id: String) -> ModelSuccessor.Pick? {
        ModelSuccessor.next(choices: apiService.chromeState?.modelChoices, settings: vm.settings) { provider, _ in provider == id }
    }

    private func remove(_ def: ProviderDef) {
        let pick = successor(leaving: def.id)
        Task {
            _ = await vm.removeProvider(def, successor: pick, apiService: apiService)
            narrowShowsDetail = false
        }
    }
}
