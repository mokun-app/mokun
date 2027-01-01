// Chat/ComposerModelThinkingPicker.swift
// The composer bar's one model-and-thinking control: a chip that names the
// model and the thinking level, and one popover with the thinking segments on
// top and the model list below. An unreachable default provider keeps its
// warning on the chip and in the popover; thinking the model fixes reads
// greyed.

import SwiftUI

struct ComposerModelThinkingChip: View {
    let status: ComposerStatus
    let isConnected: Bool
    let tier: ComposerWidthTier
    /// False where the surface has no thinking control (the model is all the chip names).
    let showsThinking: Bool
    let thinkingMode: String
    let thinkingCapabilities: ChatThinkingCapabilities
    let isSavingThinking: Bool
    let onSelectThinking: (String) -> Void
    let catalogGroups: [ProviderModelGroup]
    let liveProvider: String
    let isSavingModel: Bool
    let onSelectModel: (String, String) -> Void
    let onOpenProviders: () -> Void

    @State private var isOpen = false
    /// False for the invisible copies the bar is measured with (`ComposerTierMeter`): only the one on screen opens.
    @Environment(\.isEnabled) private var isEnabled
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService

    private var lacksModel: Bool { ComposerNoModel.lacksModel(activeModel: status.activeModel) }

    private var unreachable: ProviderCatalogStatusRow? {
        ProviderCatalogPresentation.unreachableDefault(status.providerCatalogStatus)
    }

    private var providerName: String? {
        unreachable.map { providerLabel($0.provider) }
    }

    private func providerLabel(_ id: String) -> String {
        catalogGroups.first { $0.providerId == id }?.providerName ?? ProviderLabels.label(for: id)
    }

    private var connected: [ConnectedProviderRow] { apiService.chromeState?.connectedProviders ?? [] }

    private var pausedProviders: Set<String> { Set(connected.filter { $0.credential.pausesModels }.map(\.provider)) }

    /// The provider the chat runs on, when its credential is gone: said on the chip like an unreachable one.
    private var pausedLive: ConnectedProviderRow? { connected.first { $0.isLive && $0.credential.pausesModels } }

    /// The one warning the chip carries: the unreachable default provider, else a live provider without a working key.
    private var warning: (providerId: String, text: String)? {
        if let row = unreachable, let providerName {
            return (row.provider, ProviderCatalogPresentation.warningHelp(providerName: providerName, row: row))
        }
        return pausedLive.map { ($0.provider, ProviderStatusText.pausedWarning(providerName: providerLabel($0.provider), credential: $0.credential)) }
    }

    var body: some View {
        Button {
            // Nothing to pick from yet: the chip leads to where a model is added.
            if lacksModel, catalogGroups.isEmpty { onOpenProviders() } else { isOpen.toggle() }
        } label: { label }
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.control))
            .disabled(isSavingModel)
            .help(help)
            .accessibilityLabel(help)
            .popover(isPresented: $isOpen, arrowEdge: .top) { popover }
            .onChange(of: appState.composerPanels.model) { _, _ in if isEnabled { isOpen = true } }
            .onChange(of: isOpen) { _, open in if open { apiService.revalidateProviderCatalogs() } }
    }

    /// A chat with no provider has no model: the chip says so rather than reading blank.
    private var modelName: String {
        status.activeModel.isEmpty
            ? String(localized: "Choose a model")
            : ModelRowText(
                model: status.activeModel,
                choice: catalogGroups.first { $0.providerId == liveProvider }?.choices[status.activeModel]
            ).title
    }

    private var label: some View {
        HStack(spacing: 6) {
            if warning != nil {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                    .foregroundStyle(MokunTheme.warning)
                    .accessibilityHidden(true)
            }
            Text(modelName)
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(maxWidth: tier.modelNameMaxWidth, alignment: .leading)
                .fixedSize(horizontal: true, vertical: false)
            if showsThinking, tier.showsThinkingLabel, !lacksModel { thinkingLabel }
            Image(systemName: "chevron.up.chevron.down")
                .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
        }
        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
        .foregroundStyle(lacksModel ? MokunTheme.accent : MokunTheme.inkSecondary)
        .padding(.horizontal, 8)
        .frame(height: MokunControlSize.regularIcon)
        .modifier(ComposerToolbarHoverFill(cornerRadius: MokunRadius.control, isActive: isOpen))
        .opacity(isSavingModel ? 0.55 : 1)
        .contentShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
    }

    private var thinkingLabel: some View {
        HStack(spacing: 4) {
            Text(verbatim: "·").foregroundStyle(MokunTheme.inkMuted)
            Text(ChatThinkingPickerChrome.chipLabel(
                mode: thinkingMode,
                levels: thinkingCapabilities.levels,
                controllable: thinkingCapabilities.controllable
            ))
            .lineLimit(1)
        }
        .foregroundStyle(thinkingCapabilities.controllable ? MokunTheme.inkSecondary : MokunTheme.inkMuted)
        .opacity(isSavingThinking ? 0.55 : 1)
    }

    private var help: String {
        let model = isConnected
            ? String(localized: "Model: \(modelName)")
            : String(localized: "Disconnected: \(modelName)")
        var text = model
        if showsThinking { text += "\n" + thinkingCapabilities.helpText }
        guard let warning else { return text }
        return warning.text + "\n" + text
    }

    private var popover: some View {
        ComposerPopoverScaffold(
            title: String(localized: "Switch the live model. Checking models in Providers fills this list."),
            footerTitle: String(localized: "Manage models…"),
            onFooter: {
                isOpen = false
                onOpenProviders()
            }
        ) {
            VStack(alignment: .leading, spacing: 12) {
                if showsThinking {
                    ComposerThinkingSegments(
                        levels: ComposerThinkingLevels.available(thinkingCapabilities),
                        selected: thinkingMode,
                        capabilities: thinkingCapabilities,
                        isSaving: isSavingThinking
                    ) { mode in
                        onSelectThinking(mode)
                    }
                    Divider()
                }
                if let warning {
                    ComposerProviderWarning(text: warning.text) {
                        isOpen = false
                        appState.presentProviders(.provider(warning.providerId))
                    }
                }
                ComposerModelsPopover(
                    groups: catalogGroups,
                    liveProvider: liveProvider,
                    liveModel: status.activeModel,
                    pausedProviders: pausedProviders,
                    onStepThinking: showsThinking ? { stepThinking($0) } : nil,
                    onSelect: { provider, model in
                        isOpen = false
                        onSelectModel(provider, model)
                    }
                )
            }
        }
    }

    private func stepThinking(_ by: Int) {
        let ids = ComposerThinkingLevels.available(thinkingCapabilities).map(\.id)
        guard thinkingCapabilities.controllable, !isSavingThinking,
              let next = ComposerModelsPopover.step(by, from: thinkingMode, in: ids), next != thinkingMode else { return }
        onSelectThinking(next)
    }
}

enum ComposerThinkingLevels {
    /// The levels the model offers.
    static func available(_ capabilities: ChatThinkingCapabilities) -> [ChatThinkingLevel] {
        capabilities.levels
    }
}

/// Segments for the thinking level, in the popover's top section. A model that
/// fixes its thinking shows them greyed with the runtime's explanation.
struct ComposerThinkingSegments: View {
    let levels: [ChatThinkingLevel]
    let selected: String
    let capabilities: ChatThinkingCapabilities
    let isSaving: Bool
    let onSelect: (String) -> Void

    private var isInteractive: Bool { capabilities.controllable && !levels.isEmpty && !isSaving }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Thinking")
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
            if levels.isEmpty || !capabilities.controllable {
                Text(capabilities.helpText)
                    .font(MokunType.chrome(MokunType.label))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                // Segments as wide as their labels; more levels than fit one row wrap into two rows of equal cells.
                ViewThatFits(in: .horizontal) {
                    rail(levels, hugsLabels: true)
                    VStack(spacing: 4) {
                        ForEach(Array(twoRows.enumerated()), id: \.offset) { _, row in
                            rail(row, hugsLabels: false)
                        }
                    }
                }
                .opacity(isInteractive ? 1 : 0.55)
                Text(ChatThinkingPickerChrome.subtitle(selected))
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var twoRows: [[ChatThinkingLevel]] {
        let half = (levels.count + 1) / 2
        return [Array(levels.prefix(half)), Array(levels.dropFirst(half))]
    }

    /// The shell's segment grammar (mode switch): an ink rail, the pick a raised paper capsule.
    private func rail(_ levels: [ChatThinkingLevel], hugsLabels: Bool) -> some View {
        HStack(spacing: 2) {
            ForEach(levels) { level in segment(level, hugsLabel: hugsLabels) }
        }
        .padding(4)
        .shellSegmentRail()
    }

    private func segment(_ level: ChatThinkingLevel, hugsLabel: Bool) -> some View {
        let isSelected = level.id == selected
        return Button { onSelect(level.id) } label: {
            Text(level.label)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
                .lineLimit(1)
                .fixedSize(horizontal: hugsLabel, vertical: false)
                .padding(.horizontal, hugsLabel ? 10 : 4)
                .frame(maxWidth: .infinity)
                .frame(height: MokunControlSize.compactIcon)
                .shellSegmentFill(selected: isSelected)
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .disabled(!isInteractive)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

/// The provider the chat runs on cannot answer, said once more where the model is chosen, with the way to it.
private struct ComposerProviderWarning: View {
    let text: String
    let onOpenProvider: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                    .foregroundStyle(MokunTheme.warning)
                    .accessibilityHidden(true)
                Text(text)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Button("Open provider", action: onOpenProvider)
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
        .padding(8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .fill(MokunTheme.warning.opacity(MokunOpacity.tint))
        )
    }
}
