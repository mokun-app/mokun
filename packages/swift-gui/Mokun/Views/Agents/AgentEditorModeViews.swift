// Agents/AgentEditorModeViews.swift
// Editor rows that are not about the instruction text: Model or Script, the
// script command with its grant, the Afterwards options (one chat, a file in
// the library) and the doctor. Layout only; AgentEditorModel decides.

import SwiftUI

/// "Runs with": a model follows the instructions, or a command runs with no AI. Sits in the
/// header of the "What it does" section.
struct AgentRunModePicker: View {
    @Bindable var model: AgentEditorModel

    var body: some View {
        MokunSegmentedControl(
            segments: [
                .init(value: false, title: "Model", help: "A model follows the instructions"),
                .init(value: true, title: "Script (no AI)", help: "Run a command with no model")
            ],
            selection: model.draft.usesScript,
            scale: .settings,
            accessibilityLabel: "Runs with"
        ) { model.draft.usesScript = $0 }
        .disabled(model.isReadOnly)
        .help(model.draft.usesScript
            ? String(localized: "The command runs as it is. No model is used.")
            : String(localized: "A model follows the instructions."))
    }
}

/// The command of a script agent and the one grant it needs to run unattended.
struct AgentScriptFields: View {
    @Bindable var model: AgentEditorModel
    /// Puts the cursor in the command field (the hint beside Save).
    var focusRequest = false
    @FocusState private var isFocused: Bool

    var body: some View {
        SettingsRow(
            title: String(localized: "Command"),
            detail: String(localized: "Runs in the project folder. Its output lands in the run chat; no output means nothing new.")
        ) {
            TextField("", text: $model.draft.script, prompt: Text(verbatim: "./backup.sh --quick"))
                .mokunTextFieldChrome(monospaced: true)
                .frame(width: SettingsMetrics.fieldWidth + 80)
                .disabled(model.isReadOnly)
                .accessibilityLabel("Command")
                .focused($isFocused)
                .onChange(of: focusRequest) { _, wanted in if wanted { isFocused = true } }
                .onChange(of: model.draft.script) { _, _ in model.clearFailure(.scriptGrant) }
        }
        if !model.draft.trimmedScript.isEmpty {
            switch model.scriptGrantState {
            case .granted:
                SettingsRow(title: String(localized: "Allowed when unattended")) {
                    MokunSymbolImage(name: "checkmark.circle", pointSize: MokunIconSize.inline, weight: .semibold)
                        .foregroundStyle(MokunTheme.success)
                        .accessibilityLabel(String(localized: "Allowed"))
                }
            case .checkedWhenSaved:
                SettingsRow(
                    title: String(localized: "Allowed when unattended"),
                    detail: String(localized: "Checked when you save.")
                ) {
                    if !model.isReadOnly {
                        Button("Allow this command when unattended") { model.allowScriptCommand() }
                            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    }
                }
            case .notGranted:
                MokunNoticeCard(tone: .warning, title: String(localized: "Needs a command grant"), systemImage: "lock") {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("A script never runs unattended without a grant that matches this command. Nobody is there to ask.")
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(verbatim: model.draft.trimmedScript)
                            .font(MokunType.mono(MokunType.monoCaption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .textSelection(.enabled)
                        if !model.isReadOnly {
                            Button("Allow this command when unattended") { model.allowScriptCommand() }
                                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                        }
                    }
                }
                .settingsCardRole(.note)
            }
            if let failure = model.failure, failure.kind == .scriptGrant {
                Label {
                    Text(failure.message)
                } icon: {
                    MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.inline, weight: .semibold)
                        .accessibilityHidden(true)
                }
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// "Continue in one chat" and "Also save as file in the library", with the last file written.
struct AgentAfterwardsOptions: View {
    @Bindable var model: AgentEditorModel
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        SettingsToggleRow(
            title: String(localized: "Continue in one chat"),
            detail: String(localized: "Every run adds to one chat instead of starting a new one."),
            isOn: $model.draft.continuesInOneChat,
            isEnabled: !model.isReadOnly
        )
        SettingsToggleRow(
            title: String(localized: "Also save as file in the library"),
            detail: String(localized: "The final answer of each run is saved as a Markdown file."),
            isOn: $model.draft.savesAsFile,
            isEnabled: !model.isReadOnly
        )
        if model.draft.savesAsFile {
            if let file = model.lastDeliveredFile {
                SettingsRow(title: String(localized: "Last saved"), detail: file) {
                    Button(AgentDeliveredFile.name(file)) { appState.presentLibrary() }
                        .buttonStyle(.plain)
                        .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                        .foregroundStyle(MokunTheme.accent)
                        .help(String(localized: "Open the library"))
                }
            }
            if let problem = model.deliveryProblem {
                Label {
                    Text("The last answer could not be saved as a file: \(problem)")
                } icon: {
                    MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.inline, weight: .semibold)
                        .accessibilityHidden(true)
                }
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

enum AgentDeliveredFile {
    /// "2026-11-07_08-00-05.md" out of "library/agent-runs/morning/2026-11-07_08-00-05.md".
    static func name(_ ref: String) -> String {
        ref.split(separator: "/").last.map(String.init) ?? ref
    }
}

/// The doctor: what stops this agent from starting unattended, and a button to look again.
struct AgentCheckPanel: View {
    @Bindable var model: AgentEditorModel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                MokunIconTile(systemImage: "checkmark.shield", size: MokunControlSize.compactIcon)
                    .accessibilityHidden(true)
                Text("Ready to run on its own?")
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
            }
            if !status.isEmpty {
                Text(status)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ForEach(Array(model.diagnostics.enumerated()), id: \.offset) { _, diagnostic in
                Label {
                    Text(AgentDiagnosticText.sentence(diagnostic))
                } icon: {
                    MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.inline, weight: .semibold)
                        .accessibilityHidden(true)
                }
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            }
            Button {
                model.checkNow()
            } label: {
                model.isChecking ? Text("Checking…") : Text("Check now")
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
            .disabled(model.isChecking || (model.draft.savedName == nil && !model.isReadOnly))
        }
        .agentInspectorCard()
    }

    private var status: String {
        if !model.diagnostics.isEmpty { return String(localized: "Found something that stops a start.") }
        if let checked = model.checkResult { return checked.ok ? String(localized: "Nothing stands in the way.") : "" }
        return String(localized: "Looks at the saved automation: model, connectors and folders.")
    }
}

/// The model of a model agent: "App default" or one from the catalog, in a popover.
struct AgentModelPickerButton: View {
    @Bindable var model: AgentEditorModel
    let catalogGroups: [ProviderModelGroup]
    @State private var isModelPickerOpen = false

    var body: some View {
        Button { isModelPickerOpen.toggle() } label: {
            SettingsPickerFieldLabel(text: modelLabel, isHovered: false)
        }
        .buttonStyle(.plain)
        .disabled(model.isReadOnly)
        .accessibilityLabel("Model")
        .accessibilityValue(modelLabel)
        .popover(isPresented: $isModelPickerOpen, arrowEdge: .bottom) {
            ComposerPopoverScaffold {
                VStack(alignment: .leading, spacing: 8) {
                    Button {
                        isModelPickerOpen = false
                        model.selectModel(nil)
                    } label: {
                        Label("App default", systemImage: model.draft.model == nil ? "checkmark" : "arrow.uturn.backward")
                            .font(MokunType.chrome(MokunType.body, weight: .medium))
                            .foregroundStyle(MokunTheme.ink)
                    }
                    .buttonStyle(.plain)
                    Divider()
                    ComposerModelsPopover(
                        groups: catalogGroups,
                        liveProvider: model.draft.model?.provider ?? "",
                        liveModel: model.draft.model?.id ?? "",
                        onSelect: { provider, id in
                            isModelPickerOpen = false
                            model.selectModel(AgentModelRef(provider: provider, id: id))
                        }
                    )
                }
            }
        }
    }

    private var modelLabel: String {
        guard let ref = model.draft.model else { return String(localized: "App default") }
        return catalogGroups.flatMap(\.models).shownName(provider: ref.provider, model: ref.id)
    }
}

/// How much a model agent thinks: "App default" or one level the chosen model offers. Absent while the model has no thinking control.
struct AgentThinkingPickerButton: View {
    @Bindable var model: AgentEditorModel
    let capabilities: ChatThinkingCapabilities
    @State private var isOpen = false

    var body: some View {
        Button { isOpen.toggle() } label: {
            SettingsPickerFieldLabel(text: label, isHovered: false)
        }
        .buttonStyle(.plain)
        .disabled(model.isReadOnly)
        .accessibilityLabel("Thinking level")
        .accessibilityValue(label)
        .popover(isPresented: $isOpen, arrowEdge: .bottom) {
            ComposerPopoverScaffold {
                VStack(alignment: .leading, spacing: 8) {
                    row(title: String(localized: "App default"), symbol: model.draft.thinking == nil ? "checkmark" : "arrow.uturn.backward", level: nil)
                    Divider()
                    ForEach(capabilities.levels) { level in
                        row(
                            title: level.label,
                            symbol: model.draft.thinking == level.id ? "checkmark" : ChatThinkingPickerChrome.icon(level.id),
                            level: level.id
                        )
                    }
                }
            }
        }
    }

    private func row(title: String, symbol: String, level: String?) -> some View {
        Button {
            isOpen = false
            model.selectThinking(level)
        } label: {
            Label(title, systemImage: symbol)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
        }
        .buttonStyle(.plain)
    }

    private var label: String {
        guard let level = model.draft.thinking else { return String(localized: "App default") }
        return ChatThinkingPickerChrome.chipLabel(mode: level, levels: capabilities.levels, controllable: capabilities.controllable)
    }
}
