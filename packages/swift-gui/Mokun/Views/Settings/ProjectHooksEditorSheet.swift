import SwiftUI

/// The project's `.mokun/hooks.json` as text; saving it is the consent to run it.
/// Layout only — `SettingsViewModel+RemainingPanes` owns the flights.
struct ProjectHooksEditorSheet: View {
    @Bindable var model: SettingsViewModel
    let onClose: () -> Void

    @Environment(MokunAPIService.self) private var api

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Project hooks")
                .mokunSectionTitle()
                .foregroundStyle(MokunTheme.ink)
            ScrollView {
                VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                    SettingsCard { editor }
                }
                .padding(2)
            }
            HStack {
                Spacer()
                Button("Done", action: onClose)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                    .keyboardShortcut(.cancelAction)
            }
        }
        .padding(24)
        .frame(width: 720, height: 620)
        .shellSheetBackground()
    }

    @ViewBuilder private var editor: some View {
            HStack(spacing: 8) {
                Label(model.hooksPath.isEmpty ? ".mokun/hooks.json" : model.hooksPath, systemImage: "doc.text")
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Spacer(minLength: 16)
                Button {
                    Task { await model.reloadHooks(apiService: api) }
                } label: {
                    Label(MokunAction.pageReload.label, systemImage: MokunAction.pageReload.symbol)
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(model.hooksLoading)
                Button {
                    Task { await model.saveHooks(apiService: api) }
                } label: {
                    Label(model.hooksSaving ? String(localized: "Saving") : String(localized: "Save"), systemImage: "square.and.arrow.down")
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(model.hooksSaving || model.hooksJson.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }

            TextEditor(text: $model.hooksJson)
                .font(MokunType.mono(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.ink)
                .scrollContentBackground(.hidden)
                .padding(6)
                .settingsFieldBackground(RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous))
                .frame(minHeight: 220)
                .settingsCardRole(.note)

            HStack(spacing: 8) {
                Button {
                    model.insertHookTemplate()
                } label: {
                    Label("Insert template", systemImage: "plus.rectangle.on.rectangle")
                }
                .buttonStyle(MokunSecondaryButtonStyle())

                Button {
                    model.revealHooksFile()
                } label: {
                    Label("Reveal", systemImage: "folder")
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(model.hooksPath.isEmpty)

                Spacer()

                if model.hooksLoading {
                    MokunSpinner(tint: MokunTheme.accent)
                } else if let hooksMessage = model.hooksMessage {
                    Text(hooksMessage)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(model.hooksMessageIsError ? MokunTheme.danger : MokunTheme.inkMuted)
                        .lineLimit(2)
                }
            }
            .settingsCardRole(.note)
            settingsNote(String(localized: "Supported events: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Stop, SubagentStop, PreCompact, Notification, SessionEnd. Tool events support matcher values like shell_exec, workspace_write, or shell_exec|shell_start. Exit code 2 blocks; stdout JSON can return decision/block or additionalContext. Hooks run shell commands with your full environment, so a hooks file from a cloned repo or an agent edit stays off until you allow it."))
    }
}
