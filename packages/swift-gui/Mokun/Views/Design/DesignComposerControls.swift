import AppKit
import SwiftUI

/// What Return does in the brief field, read from the focused field editor:
/// while an input method still holds marked text, Return belongs to it.
@MainActor
enum DesignBriefReturn {
    case create
    case newline
    case inputMethod

    static func resolve(modifiers: EventModifiers, fieldEditor: NSTextView?) -> DesignBriefReturn {
        if fieldEditor?.hasMarkedText() == true { return .inputMethod }
        return modifiers.contains(.shift) || modifiers.contains(.option) ? .newline : .create
    }

    /// A line break at the caret (replacing a selection), through the editor's own edit path.
    static func insertNewline(into fieldEditor: NSTextView) {
        fieldEditor.insertText("\n", replacementRange: fieldEditor.selectedRange())
    }
}

/// The start page composer's quiet pickers (Design system, Model) and its "+":
/// a small caption over the current value, one look for all three (T4).
struct DesignComposerChipLabel: View {
    var caption: String?
    var value: String?
    var systemImage: String?
    var swatches: [String] = []
    var isOpen = false
    /// A row in a column of choices (the project page's "Start with context").
    var fillsWidth = false

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        HStack(spacing: 8) {
            if let systemImage {
                MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.toolbar, weight: .medium)
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            if !swatches.isEmpty {
                DesignSwatchDots(swatches: swatches)
            }
            if caption != nil || value != nil {
                VStack(alignment: .leading, spacing: 1) {
                    if let caption {
                        HStack(spacing: 4) {
                            Text(caption)
                                .font(MokunType.chrome(MokunType.badge, weight: .medium))
                            MokunSymbolImage(name: isOpen ? "chevron.up" : "chevron.down", pointSize: MokunIconSize.chevron, weight: .bold)
                        }
                        .foregroundStyle(MokunTheme.inkMuted)
                    }
                    if let value {
                        Text(value)
                            .font(MokunType.chrome(MokunType.label, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                }
            }
        }
        .padding(.horizontal, systemImage != nil && value == nil ? 0 : 10)
        .frame(minWidth: 40, maxWidth: fillsWidth ? .infinity : nil, minHeight: 40, alignment: fillsWidth ? .leading : .center)
        .background(shape.fill(isHovered || isOpen ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : MokunTheme.panelBackground))
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        .contentShape(shape)
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
    }
}

/// Design-system swatches are runtime data drawn as small dots.
struct DesignSwatchDots: View {
    let swatches: [String]
    var size: CGFloat = 8

    var body: some View {
        HStack(spacing: 2) {
            ForEach(swatches, id: \.self) { hex in
                Circle()
                    .fill(DesignSwatch.color(hex) ?? MokunTheme.inkMuted)
                    // A hairline keeps light swatches (white, paper greys) visible.
                    .overlay(Circle().strokeBorder(MokunTheme.ink.opacity(MokunOpacity.tintStrong), lineWidth: 0.5))
                    .frame(width: size, height: size)
            }
        }
        .accessibilityHidden(true)
    }
}

/// The Design system chip of an open design's chat composer while the design has no page yet: the system the
/// design follows now; it opens the page panel, where the system is switched. With a page the panel's own
/// row replaces it. Compact (swatches or icon only) when the toolbar is narrow.
struct DesignSystemComposerChip: View {
    var isCompact = false

    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects

    var body: some View {
        if let project = store.openProject(in: chatProjects.projects), store.selectedPage == nil {
            let isOpen = store.showsPagePanel && store.pagePanel.tab == .change
            let system = DesignSystemSwitchPanel.current(in: store.pack, project.design)
            // A library system removed since keeps its copy in the project, named by its title.
            let title = system?.title ?? project.design?.importedDesignSystem ?? String(localized: "None")
            let swatches = Array((system?.swatches ?? []).prefix(4))
            Button { store.toggleChangeTab() } label: {
                HStack(spacing: 6) {
                    if swatches.isEmpty {
                        MokunSymbolImage(name: "swatchpalette", pointSize: MokunIconSize.toolbar, weight: .medium)
                    } else {
                        DesignSwatchDots(swatches: swatches)
                    }
                    if !isCompact {
                        Text(title)
                            .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .frame(minWidth: MokunControlSize.row, maxWidth: 140, alignment: .leading)
                        Image(systemName: "chevron.up.chevron.down")
                            .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .accessibilityHidden(true)
                    }
                }
                .foregroundStyle(MokunTheme.inkSecondary)
                .padding(.horizontal, isCompact ? 0 : 8)
                .frame(minWidth: MokunControlSize.regularIcon, minHeight: MokunControlSize.regularIcon)
                .modifier(ComposerToolbarHoverFill(cornerRadius: MokunRadius.control, isActive: isOpen))
                .contentShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
            }
            .buttonStyle(.plain)
            .focusable(false)
            .help("Choose the colors, type and components this design follows")
            .accessibilityLabel("Design system: \(title)")
        }
    }
}

/// The start page's Model chip: the composer pick that new chats start with, and the thinking
/// level designs on that model run at. Same catalog and the same `setModel` as the chat
/// composer's model pill (the `main` role's only owner) — no second model store.
struct DesignModelChip: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var isPresented = false
    @State private var isSaving = false
    @State private var thinking: ChatThinkingCapabilities?

    private var settings: AppSettings? { apiService.cachedSettings }

    /// What the levels belong to; they are read again when it changes and whenever the picker opens.
    private var thinkingKey: [String] {
        [settings?.liveProviderId ?? "", settings?.defaultModel ?? "", "\(apiService.isConnected)", "\(isPresented)"]
    }

    private var chipValue: String {
        guard let thinking, let level = thinking.designLevelId, thinking.controllable else { return modelLabel }
        let label = ChatThinkingPickerChrome.chipLabel(mode: level, levels: thinking.levels, controllable: true)
        return "\(modelLabel) · \(label)"
    }

    private var modelLabel: String {
        guard let settings, !settings.defaultModel.isEmpty else { return String(localized: "Choose") }
        return settings.shownModelName(provider: settings.liveProviderId, model: settings.defaultModel)
    }

    var body: some View {
        Button { isPresented.toggle() } label: {
            DesignComposerChipLabel(caption: String(localized: "Model"), value: chipValue, isOpen: isPresented)
                .opacity(isSaving ? 0.55 : 1)
        }
        .buttonStyle(.plain)
        .disabled(settings == nil || isSaving)
        .help(settings == nil ? String(localized: "Connecting to the runtime…") : String(localized: "The model this design starts with — \(settings?.defaultModel ?? "")"))
        .accessibilityLabel("Model: \(chipValue)")
        .popover(isPresented: $isPresented, arrowEdge: .bottom) {
            if let settings {
                ComposerPopoverScaffold(
                    title: String(localized: "The model new designs start with. You can switch it in the chat any time."),
                    footerTitle: String(localized: "Manage models…"),
                    onFooter: {
                        isPresented = false
                        appState.presentSettings(.providers)
                    }
                ) {
                    VStack(alignment: .leading, spacing: 12) {
                        if let thinking, let level = thinking.designLevelId {
                            ComposerThinkingSegments(
                                levels: thinking.levels, selected: level, capabilities: thinking,
                                isSaving: isSaving, onSelect: pickThinking
                            )
                            MokunDivider()
                        }
                        ComposerModelsPopover(
                            groups: settings.catalogGroups(
                                catalog: apiService.cachedProviderCatalog,
                                hiding: apiService.chromeState?.unavailableModels ?? []
                            ),
                            liveProvider: settings.liveProviderId,
                            liveModel: settings.defaultModel,
                            onSelect: pick
                        )
                    }
                }
            }
        }
        .task(id: apiService.isConnected) {
            if apiService.isConnected { _ = await apiService.loadSettingsCached() }
        }
        .task(id: thinkingKey) { await loadThinking() }
    }

    private func loadThinking() async {
        guard apiService.isConnected, let settings, !settings.defaultModel.isEmpty else { return }
        let loaded = try? await apiService.thinkingCapabilities(
            provider: settings.liveProviderId, model: settings.defaultModel
        )
        if !Task.isCancelled { thinking = loaded }
    }

    private func pickThinking(_ level: String) {
        guard let settings, level != thinking?.designLevelId else { return }
        isSaving = true
        Task {
            defer { isSaving = false }
            do {
                _ = try await apiService.setDesignThinkingMode(
                    level, provider: settings.liveProviderId, model: settings.defaultModel
                )
                await loadThinking()
            } catch {
                appState.showToast(String(localized: "Could not save thinking mode — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    private func pick(_ provider: String, _ model: String) {
        isPresented = false
        guard provider != settings?.liveProviderId || model != settings?.defaultModel else { return }
        isSaving = true
        Task {
            defer { isSaving = false }
            do {
                _ = try await apiService.setModel(model, provider: provider)
                _ = try? await apiService.refreshSettingsCache()
            } catch {
                appState.showToast(String(localized: "Could not switch the model — \(error.localizedDescription)"), isError: true)
            }
        }
    }
}
