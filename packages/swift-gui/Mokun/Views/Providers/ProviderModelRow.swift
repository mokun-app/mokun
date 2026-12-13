// Views/Providers/ProviderModelRow.swift
// One model of a provider: its switch (= in the chat menu), its name, what is known about it and its limits.

import SwiftUI

/// A model as the Models group lists it: what the provider lists, what is checked, and the runtime's facts.
struct ProviderModelItem: Identifiable, Equatable {
    let model: String
    let entry: EnabledProviderModel?
    let choice: WireModelChoice?

    var id: String { model }
    var isEnabled: Bool { entry != nil }
    var contextTokens: Int? { entry?.contextTokens ?? choice?.contextTokens }
}

enum ProviderModelList {
    /// The checked models first, in the order they were checked, then the rest in the provider's own order.
    static func items(available: [String], enabled: [EnabledProviderModel], choices: [WireModelChoice]) -> [ProviderModelItem] {
        let facts = Dictionary(choices.map { ($0.model, $0) }, uniquingKeysWith: { first, _ in first })
        let checked = Set(enabled.map(\.model))
        let ids = enabled.map(\.model) + available.filter { !checked.contains($0) }
        var seen = Set<String>()
        return ids.filter { seen.insert($0).inserted }.map { id in
            ProviderModelItem(model: id, entry: enabled.first { $0.model == id }, choice: facts[id])
        }
    }

    static let searchThreshold = 8

    static func filtered(_ items: [ProviderModelItem], onlyChecked: Bool, query: String) -> [ProviderModelItem] {
        let text = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return items.filter { item in
            (!onlyChecked || item.isEnabled)
                && (text.isEmpty || item.model.localizedCaseInsensitiveContains(text)
                    || (item.entry?.label?.localizedCaseInsensitiveContains(text) ?? false))
        }
    }
}

struct ProviderModelRow: View {
    let item: ProviderModelItem
    let isLive: Bool
    let isPaused: Bool
    let askTurnOff: ProviderTurnOffAsk?
    let onToggle: (Bool) -> Void
    let onKeepOn: () -> Void
    let onTurnOffAndSwitch: () -> Void
    let onSaveLimits: (Int?, Int?, String?) -> Void

    @State private var isEditingLimits = false

    var body: some View {
        HStack(spacing: 12) {
            Toggle(isOn: Binding(get: { item.isEnabled }, set: { onToggle($0) })) { Text(verbatim: spokenName) }
                .labelsHidden()
                .toggleStyle(.mokunSwitch)
                .controlSize(.small)
                .accessibilityLabel(Text(verbatim: spokenName))
                .popover(item: Binding(get: { askTurnOff }, set: { if $0 == nil { onKeepOn() } }), arrowEdge: .bottom) { ask in
                    ProviderTurnOffPopover(ask: ask, onKeep: onKeepOn, onConfirm: onTurnOffAndSwitch)
                }
            names
            Spacer(minLength: 8)
            facts
            if item.isEnabled {
                MokunToolbarButton(systemImage: "slider.horizontal.3", help: "Model limits") { isEditingLimits = true }
                    .popover(isPresented: $isEditingLimits, arrowEdge: .trailing) {
                        ModelLimitsPopover(model: item.model, overrides: item.entry) { context, output, ref in
                            onSaveLimits(context, output, ref)
                            isEditingLimits = false
                        }
                    }
            }
        }
        .padding(.vertical, 6)
        .frame(minHeight: MokunControlSize.compactIcon)
        .opacity(isPaused ? MokunOpacity.dimmed : 1)
        .accessibilityElement(children: .contain)
    }

    private var spokenName: String {
        let name = item.entry?.shownName ?? item.model
        return isPaused ? String(localized: "\(name), paused, needs key") : name
    }

    @ViewBuilder private var names: some View {
        if let label = item.entry?.label {
            VStack(alignment: .leading, spacing: 1) {
                Text(label).font(MokunType.chrome(MokunType.body)).foregroundStyle(MokunTheme.ink).lineLimit(2)
                Text(item.model).font(MokunType.mono(MokunType.monoCaption)).foregroundStyle(MokunTheme.inkMuted).lineLimit(1).truncationMode(.middle)
            }
        } else {
            Text(item.model)
                .font(MokunType.mono(MokunType.body))
                .foregroundStyle(item.isEnabled ? MokunTheme.ink : MokunTheme.inkSecondary)
                .lineLimit(2)
                .truncationMode(.middle)
                .textSelection(.enabled)
        }
    }

    private var facts: some View {
        HStack(spacing: 10) {
            if isPaused {
                Text("Paused").foregroundStyle(MokunTheme.warning)
            } else if item.choice?.loaded == false {
                Text("Not loaded").foregroundStyle(MokunTheme.inkMuted)
            }
            if let summary = ModelLimitsFormat.summary(item.entry) {
                Text(summary).foregroundStyle(MokunTheme.inkSecondary)
            } else if let tokens = item.contextTokens {
                Text("\(ModelLimitsFormat.format(tokens)) context", comment: "Model row: context window, e.g. 262k context")
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            if isLive { Text("In chat").foregroundStyle(MokunTheme.accent).fontWeight(.semibold) }
        }
        .font(MokunType.chrome(MokunType.caption))
        .lineLimit(1)
    }
}

/// The switch of the model chats run on was turned off: where chats go instead, or why it stays on.
struct ProviderTurnOffAsk: Identifiable, Equatable {
    let model: String
    let successor: ModelSuccessor.Pick?
    var id: String { model }
}

struct ProviderTurnOffPopover: View {
    let ask: ProviderTurnOffAsk
    let onKeep: () -> Void
    let onConfirm: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Chats run on this model").font(MokunType.chrome(MokunType.body, weight: .semibold)).foregroundStyle(MokunTheme.ink)
            Text(message)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) {
                Spacer(minLength: 0)
                Button("Keep it on", action: onKeep).buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                if ask.successor != nil {
                    Button("Turn off and switch", action: onConfirm).buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                }
            }
        }
        .padding(14)
        .frame(width: 300)
    }

    private var message: String {
        guard let pick = ask.successor else {
            return String(localized: "It is the only model that is on. Turn on another one first, then this one can go.")
        }
        let from = pick.providerLabel.map { String(localized: "\(pick.name) from \($0)") } ?? pick.name
        return String(localized: "If you turn it off, chats continue with \(from). You can pick another one in the chat menu any time.")
    }
}
