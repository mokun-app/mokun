// Views/LocalModels/LocalModelSetupChoices.swift
// The choices of "Customize": the ones for everybody, and those behind "Expert settings". A choice that
// equals the automatic value is not kept.

import SwiftUI

struct LocalModelSetupChoices: View {
    @Bindable var model: LocalModelSetupViewModel
    let setup: LocalModelSetup
    let onShow: (String?) -> Void

    var body: some View {
        SettingsCard {
            if setup.shortestTokens < setup.trainedTokens { length }
            if model.isReadingVersions || model.versions.count > 1 { quality }
            if let table = setup.wordTable {
                SettingsToggleRow(
                    title: String(localized: "Read the word table from the SSD"),
                    detail: String(localized: "Saves \(LocalModelText.memory(table.sizeMiB)) of memory. Answers stay the same.", comment: "The argument is a size"),
                    isOn: choice(\.tableOnDisk, automatic: setup.automatic.tableOnDisk)
                )
            }
            settingsPickerRow(
                String(localized: "Free the memory"),
                detail: String(localized: "When Mokun hasn't used the model for a while"),
                selection: choice(\.idleMinutes, automatic: setup.automatic.idleMinutes),
                options: LocalModelSetupText.idleSteps(setup).map { SettingsSegmentOption(value: $0, label: LocalModelSetupText.idle($0)) }
            )
        }
    }

    private func choice<Value: Equatable>(_ path: WritableKeyPath<LocalModelChoices, Value?>, automatic: Value) -> Binding<Value> {
        Binding(get: { model.choices[keyPath: path] ?? automatic }, set: { model.choices[keyPath: path] = $0 == automatic ? nil : $0 })
    }

    // MARK: - Conversation length

    private var tokens: Int { model.choices.contextTokens ?? setup.automatic.contextTokens }

    private var length: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                SettingsRowText(title: String(localized: "Conversation length"))
                if model.choices.contextTokens != nil {
                    Button("Back to automatic") { model.choices.contextTokens = nil }
                        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
                        .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                        .foregroundStyle(MokunTheme.accent)
                }
                Spacer(minLength: 8)
                Text(LocalModelSetupText.length(tokens))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            Slider(
                value: Binding(
                    get: { LocalModelSetupText.position(tokens) },
                    set: { model.choices.contextTokens = LocalModelSetupText.tokens(at: $0, in: setup) }
                ),
                in: LocalModelSetupText.position(setup.shortestTokens) ... LocalModelSetupText.position(setup.trainedTokens)
            )
            .tint(MokunTheme.accentFill)
            .accessibilityLabel(Text("Conversation length"))
            .accessibilityValue(LocalModelSetupText.length(tokens))
            HStack {
                Text("Short, \(LocalModelSetupText.short(setup.shortestTokens))", comment: "Start of the conversation length slider; the argument reads 32k")
                Spacer(minLength: 8)
                Text("Longest, \(LocalModelSetupText.short(setup.trainedTokens))", comment: "End of the conversation length slider; the argument reads 262k")
            }
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkMuted)
            .accessibilityHidden(true)
        }
        .padding(.vertical, 6)
    }

    // MARK: - Quality

    private var quality: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                SettingsRowText(title: String(localized: "Quality", comment: "How exact a model version is"))
                if model.isReadingVersions { MokunSpinner() }
            }
            if !model.versions.isEmpty {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 170), spacing: 8)], spacing: 8) {
                    ForEach(model.versions) { version in
                        LocalModelVersionTile(version: version, isHere: isHere(version), isSelected: version.version == model.selectedVersion) { choose(version) }
                    }
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel(Text("Quality", comment: "How exact a model version is"))
            }
        }
        .padding(.vertical, 6)
    }

    private func isHere(_ version: LocalModelVersion) -> Bool { version.installed || version.version == setup.version }

    /// Another version that is here has its own choices.
    private func choose(_ version: LocalModelVersion) {
        if version.installed, version.version != setup.version { onShow(model.idOf(version)) } else { model.choose(version) }
    }
}

private struct LocalModelVersionTile: View {
    let version: LocalModelVersion
    let isHere: Bool
    let isSelected: Bool
    let onChoose: () -> Void

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        Button(action: onChoose) {
            VStack(alignment: .leading, spacing: 2) {
                Text(LocalModelSetupText.versionName(version))
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Text(LocalModelSetupText.versionNote(version, isHere: isHere))
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(isSelected ? MokunTheme.accentFill.opacity(MokunOpacity.tint) : .clear, in: shape)
            .overlay(shape.strokeBorder(isSelected ? MokunTheme.accentFill : MokunTheme.borderSoft, lineWidth: isSelected ? 1.5 : 1))
            .contentShape(shape)
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.control))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

// MARK: - Expert settings

struct LocalModelExpertChoices: View {
    @Bindable var model: LocalModelSetupViewModel
    let setup: LocalModelSetup

    var body: some View {
        SettingsCard {
            settingsPickerRow(
                String(localized: "Temperature"),
                selection: $model.choices.temperature,
                options: LocalModelSetupText.temperatureSteps(model.choices.temperature).map { SettingsSegmentOption(value: $0, label: LocalModelSetupText.temperature($0)) }
            )
            if let layers = setup.layers {
                settingsPickerRow(
                    String(localized: "Layers on the graphics chip"),
                    selection: $model.choices.gpuLayers,
                    options: LocalModelSetupText.layerSteps(layers, chosen: model.choices.gpuLayers).map { SettingsSegmentOption(value: $0, label: LocalModelSetupText.layers($0, of: layers)) }
                )
            }
            settingsPickerRow(
                String(localized: "Conversation cache"),
                detail: String(localized: "Half the memory at 8 bits, slightly less exact"),
                selection: Binding(get: { model.choices.cacheBits ?? 16 }, set: { model.choices.cacheBits = $0 == 16 ? nil : $0 }),
                options: [16, 8].map { SettingsSegmentOption(value: $0, label: String(localized: "\($0) bit", comment: "Bits per number of a model's conversation cache")) }
            )
            if setup.images {
                SettingsToggleRow(
                    title: String(localized: "Understand images"),
                    isOn: Binding(get: { model.choices.images != false }, set: { model.choices.images = $0 ? nil : false })
                )
            }
            startOptions
        }
    }

    private var startOptions: some View {
        VStack(alignment: .leading, spacing: 8) {
            SettingsRowText(title: String(localized: "Extra start options"))
            TextField(text: Binding(get: { model.choices.startOptions ?? "" }, set: { model.choices.startOptions = $0.isEmpty ? nil : $0 })) {
                Text(verbatim: "--ubatch-size 1024")
            }
            .font(MokunType.mono(MokunType.monoCaption))
            .settingsTextFieldChrome()
            .accessibilityLabel(Text("Extra start options"))
            if let refused = setup.refusedOption {
                Text("\(refused) cannot be used here.", comment: "The argument is a start option such as --port")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
            }
        }
        .padding(.vertical, 6)
    }
}
