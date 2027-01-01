// Chat/ComposerModelsPopover.swift
// The provider-grouped model list of every model picker: pick by click, or with the arrow keys and Return.

import SwiftUI

struct ComposerModelsPopover: View {
    let groups: [ProviderModelGroup]
    let liveProvider: String
    let liveModel: String
    /// Providers whose key or sign-in is gone (`connectedProviders`); a snapshot's `paused` per model says the same.
    var pausedProviders: Set<String> = []
    /// Left and right arrow, where the same popover offers thinking levels: one level down or up.
    var onStepThinking: ((Int) -> Void)?
    let onSelect: (String, String) -> Void

    /// The row the arrow keys are on; nil until one is pressed.
    @State private var highlighted: String? = nil
    @FocusState private var hasKeyboard: Bool

    var body: some View {
        if groups.isEmpty {
            MokunEmptyState(compact: "No models in the catalog yet. Check models in Providers to show them here.")
        } else {
            ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(groups) { group in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(group.providerName)
                                .font(MokunTheme.chromeFont(MokunType.caption, weight: .semibold))
                                .foregroundStyle(MokunTheme.inkMuted)
                                .padding(.horizontal, 8)
                            ForEach(group.models) { entry in
                                let selected = liveProvider == entry.provider && liveModel == entry.model
                                let paused = isPaused(entry, in: group)
                                let text = ModelRowText(model: entry.model, choice: group.choices[entry.model], isPaused: paused)
                                ComposerPickerRow(
                                    selected: selected,
                                    icon: "cpu",
                                    title: text.title,
                                    subtitle: nil,
                                    titleLines: 2,
                                    idLine: text.idLine,
                                    factsLine: text.factsLine,
                                    isPaused: paused
                                ) {
                                    onSelect(entry.provider, entry.model)
                                }
                                .background(
                                    RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                                        .fill(highlighted == entry.id ? MokunTheme.ink.opacity(MokunOpacity.hoverFill) : Color.clear)
                                )
                                .id(entry.id)
                            }
                        }
                    }
                }
            }
            .onAppear { if let ownId { proxy.scrollTo(ownId, anchor: .center) } }
            .onChange(of: highlighted) { _, id in if let id { proxy.scrollTo(id) } }
            }
            .frame(maxHeight: 280)
            .focusable()
            .focused($hasKeyboard)
            .focusEffectDisabled()
            .onKeyPress(phases: [.down, .repeat], action: handleKey)
            .mokunFocusOnAppear { hasKeyboard = true }
        }
    }

    private var ownId: String? {
        groups.flatMap(\.models).first { $0.provider == liveProvider && $0.model == liveModel }?.id
    }

    private func isPaused(_ entry: EnabledProviderModel, in group: ProviderModelGroup) -> Bool {
        pausedProviders.contains(group.providerId) || group.choices[entry.model]?.paused != nil
    }

    private func handleKey(_ press: KeyPress) -> KeyPress.Result {
        let entries = groups.flatMap { group in group.models.filter { !isPaused($0, in: group) } }
        switch press.key {
        case .upArrow, .downArrow:
            highlighted = Self.step(press.key == .upArrow ? -1 : 1, from: highlighted ?? ownId, in: entries.map(\.id))
        case .leftArrow, .rightArrow:
            guard let onStepThinking else { return .ignored }
            onStepThinking(press.key == .leftArrow ? -1 : 1)
        case .return:
            guard let entry = entries.first(where: { $0.id == highlighted }) else { return .ignored }
            onSelect(entry.provider, entry.model)
        default: return .ignored
        }
        return .handled
    }

    /// The id one step from `current`, held at both ends; an unknown `current` starts at the first.
    nonisolated static func step(_ by: Int, from current: String?, in ids: [String]) -> String? {
        guard let index = current.flatMap(ids.firstIndex(of:)) else { return ids.first }
        return ids[min(max(index + by, 0), ids.count - 1)]
    }

    /// A model id as people read it: its last path segment without the
    /// weights file's extension (`…/Qwen3.6-35B-A3B-Q4_K_M.gguf` →
    /// `Qwen3.6-35B-A3B-Q4_K_M`). The quantization stays: two picks must
    /// never read alike.
    nonisolated static func displayName(_ model: String) -> String {
        var name = model
        if let slash = name.lastIndex(of: "/") {
            name = String(name[name.index(after: slash)...])
        }
        for suffix in [".gguf", ".safetensors"] where name.lowercased().hasSuffix(suffix) && name.count > suffix.count {
            name = String(name.dropLast(suffix.count))
        }
        return name.isEmpty ? model : name
    }
}

/// What one model row of the picker says, from the id and the runtime's optional facts for it.
struct ModelRowText: Equatable {
    let title: String
    /// The id under the readable name; nil when the id itself is the title.
    let idLine: String?
    let factsLine: String?

    init(model: String, choice: WireModelChoice?, isPaused: Bool = false, locale: Locale = ComposerContextPopover.displayLocale()) {
        let shown = ComposerModelsPopover.displayName(model)
        if let name = choice?.displayName?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty {
            title = name
            idLine = model
        } else {
            title = shown
            idLine = nil
        }
        var facts: [String] = []
        if isPaused { facts.append(String(localized: "Needs key", comment: "Model picker: the provider has no working key, so the model cannot be picked")) }
        if let tokens = choice?.contextTokens, tokens > 0 {
            facts.append(String(localized: "\(ComposerContextPopover.compactNumber(tokens, locale: locale)) context", comment: "Model picker: context window, e.g. 16K context"))
        }
        if choice?.hosting == "local" { facts.append(String(localized: "Local")) }
        if choice?.loaded == false { facts.append(String(localized: "Not loaded")) }
        factsLine = facts.isEmpty ? nil : facts.joined(separator: " · ")
    }
}
