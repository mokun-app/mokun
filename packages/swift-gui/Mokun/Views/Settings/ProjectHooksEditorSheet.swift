import SwiftUI

/// What Claude Code's settings files declare, first because it may wait for approval, and the project's
/// `.mokun/hooks.json` as text.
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
                    if let imported = model.importedHooks {
                        SettingsCard {
                            ImportedClaudeHooksBlock(
                                imported: imported,
                                isApproving: model.importedHooksApproving,
                                message: model.importedHooksMessage,
                                messageIsError: model.importedHooksMessageIsError,
                                canApprove: !model.hooksLoading && !model.hooksSaving,
                                onApprove: { Task { await model.approveImportedHooks(apiService: api) } }
                            )
                        }
                    }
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
                .disabled(model.hooksLoading || model.importedHooksApproving)
                Button {
                    Task { await model.saveHooks(apiService: api) }
                } label: {
                    Label(model.hooksSaving ? String(localized: "Saving") : String(localized: "Save"), systemImage: "square.and.arrow.down")
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(model.hooksSaving || model.importedHooksApproving || model.hooksJson.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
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
            settingsNote(String(localized: "Supported events: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Stop, SubagentStop, PreCompact, Notification, SessionEnd. Tool events support matcher values like shell_exec, workspace_write, or shell_exec|shell_start. Exit code 2 blocks; stdout JSON can return decision/block or additionalContext. Hooks run shell commands with your full environment, so a hooks file from a cloned repo or an agent edit stays off until you save it here."))
    }
}

/// Project Hooks → hooks imported read-only from Claude Code settings files.
/// Layout only — `SettingsViewModel+RemainingPanes` owns the approve flight.
private struct ImportedClaudeHooksBlock: View {
    let imported: ImportedProjectHooks
    let isApproving: Bool
    let message: String?
    let messageIsError: Bool
    let canApprove: Bool
    let onApprove: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text("Imported from Claude Code")
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                Spacer()
                trustLabel
            }

            VStack(alignment: .leading, spacing: 2) {
                ForEach(imported.sources, id: \.self) { source in
                    Label(source, systemImage: "doc.text")
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                        .help(source)
                }
            }

            ScrollView {
                Text(imported.json)
                    .font(MokunType.mono(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(10)
            }
            .frame(minHeight: 120, maxHeight: 220)
            .settingsFieldBackground(RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous))
            .accessibilityLabel("Imported hooks JSON (read-only)")

            HStack(spacing: 8) {
                if imported.needsApproval {
                    Button(action: onApprove) {
                        Label(isApproving ? String(localized: "Approving") : String(localized: "Approve imported hooks"), systemImage: "checkmark.shield")
                    }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(isApproving || !canApprove)
                    .help("Allow exactly these commands to run in this project")
                }
                Spacer()
                if isApproving {
                    MokunSpinner(tint: MokunTheme.accent)
                } else if let message {
                    Text(message)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(messageIsError ? MokunTheme.danger : MokunTheme.inkMuted)
                        .lineLimit(3)
                } else if let note = imported.trustNote {
                    Text(note)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(3)
                }
            }

            settingsNote(String(localized: "Read from Claude Code settings and translated to Mokun tool names. Edit them in those files; Mokun never writes them. What is new or changed stays off until you approve it."))
        }
    }

    @ViewBuilder
    private var trustLabel: some View {
        if imported.isTrusted {
            Label("Approved", systemImage: "checkmark.seal.fill")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.success)
        } else if let note = imported.trustNote {
            Label(imported.trust?.state == "changed" ? String(localized: "Changed") : String(localized: "Not approved"), systemImage: "exclamationmark.shield")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.warning)
                .help(note)
        } else {
            MokunEmptyState(compact: "Nothing to approve")
        }
    }
}
