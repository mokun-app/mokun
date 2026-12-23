// Views/LocalModels/LocalModelSetupPage.swift
// "Customize" of one local model: what it takes of the memory, and the choices that change it.

import SwiftUI

struct LocalModelSetupPage: View {
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel
    /// Another model's page, or nil for the list.
    let onShow: (String?) -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var model: LocalModelSetupViewModel
    @State private var showsExpert = false

    init(id: String, vm: ProvidersViewModel, local: LocalModelsViewModel, model: LocalModelSetupViewModel? = nil, showsExpert: Bool = false, onShow: @escaping (String?) -> Void) {
        self.vm = vm
        self.local = local
        self.onShow = onShow
        _model = State(initialValue: model ?? LocalModelSetupViewModel(id: id))
        _showsExpert = State(initialValue: showsExpert)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                VStack(alignment: .leading, spacing: 8) {
                    MokunToolbarLabelButton(title: .verbatim("Mokun"), systemImage: "chevron.left", help: "Back to all models") { onShow(nil) }
                        // Its glyph, not its hover shape, stands on the page's edge.
                        .padding(.leading, -8)
                    if let setup = model.setup {
                        Text(setup.name).mokunText(.heading).foregroundStyle(MokunTheme.ink).accessibilityAddTraits(.isHeader)
                    }
                }
                if let setup = model.setup {
                    if let need = setup.need, let computer = local.library?.computer {
                        LocalModelSetupMemory(need: need, totalMiB: computer.totalMiB)
                    }
                    LocalModelSetupChoices(model: model, setup: setup, onShow: onShow)
                    InspectorDisclosure(title: String(localized: "Expert settings"), isExpanded: $showsExpert) {
                        LocalModelExpertChoices(model: model, setup: setup)
                    }
                } else if let error = model.errorMessage {
                    Text(error).font(MokunType.chrome(MokunType.body)).foregroundStyle(MokunTheme.danger)
                } else {
                    MokunSettingsSkeleton()
                }
            }
            .frame(maxWidth: SettingsMetrics.pageMaxWidth, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.top, 8)
            .padding(.bottom, 40)
        }
        .safeAreaInset(edge: .bottom) {
            if model.setup != nil, model.isChanged { changeBar }
        }
        .accessibilityElement(children: .contain)
        .task { if model.setup == nil { model.open(apiService) } }
        .task(id: model.changes) {
            // A slider being dragged asks once it rests.
            try? await Task.sleep(for: .milliseconds(150))
            if !Task.isCancelled { model.work(apiService) }
        }
        .onDisappear { model.cancelPendingWork() }
    }

    private var changeBar: some View {
        let verdict = LocalModelSetupVerdict.make(model.otherVersion, isTooLarge: model.isTooLarge)
        return MokunChangeBar(text: model.errorMessage ?? verdict.text) {
            Button("Discard") { model.discard() }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            let label = ImportBusyLabel(title: verdict.action, isBusy: model.isApplying)
            Group {
                if verdict.isDoubtful {
                    Button(action: apply) { label }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                } else {
                    Button(action: apply) { label }.buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                }
            }
            .disabled(model.isApplying || model.setup?.refusedOption != nil)
        }
        .padding(.horizontal, ShellModalMetrics.contentInset)
        .padding(.bottom, 16)
        .frame(maxWidth: SettingsMetrics.pageMaxWidth + 2 * ShellModalMetrics.contentInset)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func apply() {
        let target = model.target
        let choices = model.choices
        let downloads = model.otherVersion != nil
        Task {
            guard await model.apply(apiService) else { return }
            vm.noteCustomized(target, choices)
            // The list shows the download.
            if downloads { onShow(nil) }
        }
    }
}

// MARK: - Memory

private struct LocalModelSetupMemory: View {
    let need: LocalModelSetup.Need
    let totalMiB: Double

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(LocalModelText.memoryHeading).fontWeight(.semibold).foregroundStyle(MokunTheme.ink)
                Spacer(minLength: 8)
                Text(LocalModelSetupText.memory(need, totalMiB: totalMiB))
                    .fontWeight(need.overMiB > 0 ? .semibold : .regular)
                    .foregroundStyle(need.overMiB > 0 ? MokunTheme.danger : MokunTheme.inkSecondary)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            .font(MokunType.chrome(MokunType.body))
            LocalModelMemoryBar(need: need, totalMiB: totalMiB)
            HStack(spacing: 14) {
                part(String(localized: "Model"), need.modelMiB, LocalModelMemoryBar.modelColor)
                if need.tableMiB > 0 {
                    part(String(localized: "Word table", comment: "A large table some local models look words up in"), need.tableMiB, LocalModelMemoryBar.tableColor)
                }
                part(String(localized: "Conversation"), need.conversationMiB, need.overMiB > 0 ? MokunTheme.danger : MokunTheme.accentFill)
                Spacer(minLength: 0)
                Text("macOS keeps \(LocalModelText.memory(max(0, totalMiB - need.budgetMiB)))", comment: "Memory a local model leaves to the system; the argument is a size")
            }
            .font(MokunType.chrome(MokunType.caption))
            .monospacedDigit()
            .foregroundStyle(MokunTheme.inkMuted)
        }
    }

    private func part(_ name: String, _ mib: Double, _ color: Color) -> some View {
        HStack(spacing: 4) {
            Circle().fill(color).frame(width: 8, height: 8).accessibilityHidden(true)
            Text(verbatim: "\(name) \(LocalModelText.memory(mib))")
        }
        .fixedSize()
    }
}
