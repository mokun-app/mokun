// Views/Providers/AllModelsDetailView.swift
// "All models": every model in the chat menu, grouped by provider. A name is renamed in place (Return saves, Esc
// cancels) and a model leaves the chat menu from here; both actions show on hover and on keyboard focus.

import SwiftUI

struct AllModelsDetailView: View {
    let vm: ProvidersViewModel
    let groups: [ProviderModelGroup]
    let rows: [ProviderSourceRow]
    let liveModel: (provider: String, model: String)?
    let onOpenProvider: (String) -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var turnOffAsk: (ask: ProviderTurnOffAsk, provider: String)?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("All models").mokunText(.heading).foregroundStyle(MokunTheme.ink).accessibilityAddTraits(.isHeader)
                    Text("Everything in the chat menu, across providers")
                        .font(MokunType.chrome(MokunType.bodySmall)).foregroundStyle(MokunTheme.inkSecondary)
                }
                if groups.isEmpty {
                    MokunEmptyState(compact: "No model is in the chat menu yet. Turn models on in a provider.")
                }
                ForEach(groups) { group in groupView(group) }
            }
            .frame(maxWidth: SettingsMetrics.pageMaxWidth, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.top, 8)
            .padding(.bottom, 40)
        }
    }

    private func groupView(_ group: ProviderModelGroup) -> some View {
        let paused = rows.first { $0.id == group.providerId }?.credential.pausesModels ?? false
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
                ProviderIconView(icon: ProviderIcon.resolve(providerId: group.providerId), size: MokunIconSize.control, isActive: true, monoTint: MokunTheme.inkSecondary)
                    .frame(width: MokunIconSize.title, height: MokunIconSize.title)
                    .accessibilityHidden(true)
                MokunSectionHeader(title: group.providerName, count: group.models.count, accessory: {
                    MokunToolbarButton(systemImage: "gearshape", help: "Provider settings") {
                        onOpenProvider(group.providerId)
                    }
                })
            }
            ForEach(group.models) { entry in
                AllModelsRow(
                    entry: entry,
                    isPaused: paused,
                    ask: turnOffAsk?.ask.model == entry.model && turnOffAsk?.provider == entry.provider ? turnOffAsk?.ask : nil,
                    onRename: { vm.renameEnabledModel(entry, to: $0, apiService: apiService) },
                    onRemove: { remove(entry) },
                    onKeepOn: { turnOffAsk = nil },
                    onTurnOffAndSwitch: { confirm(entry) }
                )
            }
        }
    }

    private func remove(_ entry: EnabledProviderModel) {
        guard liveModel.map({ $0.provider == entry.provider && $0.model == entry.model }) == true else {
            vm.removeEnabledModel(entry, apiService: apiService)
            return
        }
        let pick = ModelSuccessor.next(choices: apiService.chromeState?.modelChoices, settings: vm.settings) { provider, model in
            provider == entry.provider && model == entry.model
        }
        turnOffAsk = (ProviderTurnOffAsk(model: entry.model, successor: pick), entry.provider)
    }

    private func confirm(_ entry: EnabledProviderModel) {
        guard let pick = turnOffAsk?.ask.successor else { return }
        turnOffAsk = nil
        Task { await vm.turnOffLiveModel(provider: entry.provider, model: entry.model, switchingTo: pick, apiService: apiService) }
    }
}

private struct AllModelsRow: View {
    let entry: EnabledProviderModel
    let isPaused: Bool
    let ask: ProviderTurnOffAsk?
    let onRename: (String) -> Void
    let onRemove: () -> Void
    let onKeepOn: () -> Void
    let onTurnOffAndSwitch: () -> Void

    @State private var isHovered = false
    @State private var isRenaming = false
    @State private var draft = ""
    @FocusState private var renameFocused: Bool
    @FocusState private var actionFocus: Action?

    private enum Action: Hashable { case rename, remove }

    private var showsActions: Bool { isHovered || actionFocus != nil || ask != nil }

    var body: some View {
        HStack(spacing: 10) {
            names
            Spacer(minLength: 8)
            facts
            actions
        }
        .padding(.vertical, 6)
        .padding(.horizontal, 8)
        .frame(minHeight: MokunPanelListMetrics.rowMinHeight)
        .background(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous).fill(isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.dimmed) : .clear))
        .opacity(isPaused ? MokunOpacity.dimmed : 1)
        .onHover { isHovered = $0 }
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder private var names: some View {
        if isRenaming {
            TextField(String(localized: "Name"), text: $draft)
                .textFieldStyle(.plain)
                .mokunTextFieldChrome()
                .focused($renameFocused)
                .mokunFocusOnAppear { renameFocused = true }
                .onSubmit(commit)
                .onExitCommand { isRenaming = false }
                .onChange(of: renameFocused) { _, focused in if !focused { commit() } }
        } else {
            VStack(alignment: .leading, spacing: 1) {
                Text(entry.shownName).mokunTier(.row).lineLimit(2).truncationMode(.middle)
                if entry.label != nil {
                    Text(entry.model).font(MokunType.mono(MokunType.monoCaption)).foregroundStyle(MokunTheme.inkMuted).lineLimit(1).truncationMode(.middle)
                }
            }
        }
    }

    private var facts: some View {
        HStack(spacing: 10) {
            if let summary = ModelLimitsFormat.summary(entry) { Text(summary).foregroundStyle(MokunTheme.inkSecondary) }
        }
        .font(MokunType.chrome(MokunType.caption))
        .lineLimit(1)
    }

    private var actions: some View {
        HStack(spacing: 2) {
            MokunToolbarButton(systemImage: "pencil", help: "Rename") {
                draft = entry.shownName
                isRenaming = true
            }
            .focused($actionFocus, equals: .rename)
            MokunToolbarButton(systemImage: "minus.circle", help: "Remove from the chat menu", action: onRemove)
                .focused($actionFocus, equals: .remove)
                .popover(item: Binding(get: { ask }, set: { if $0 == nil { onKeepOn() } }), arrowEdge: .bottom) { ask in
                    ProviderTurnOffPopover(ask: ask, onKeep: onKeepOn, onConfirm: onTurnOffAndSwitch)
                }
        }
        .opacity(showsActions && !isRenaming ? 1 : 0)
    }

    /// Return and focus loss land here; Escape has already left rename mode, so it never commits.
    private func commit() {
        guard isRenaming else { return }
        isRenaming = false
        guard draft.trimmingCharacters(in: .whitespacesAndNewlines) != entry.shownName else { return }
        onRename(draft)
    }
}
