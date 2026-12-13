// Agents/AgentEditorHeader.swift
// The top of the agent editor: back link, Active switch and Run now, the title with its subtitle,
// and beside Save the hint that names what is missing. Layout only; AgentEditorModel decides.

import SwiftUI

struct AgentEditorHeader: View {
    let model: AgentEditorModel
    /// Back to the list; the editor asks first when there is something to lose.
    let onBack: () -> Void
    /// Takes the user to the field the hint names.
    let onFix: (AgentDraftProblem) -> Void

    private var locked: Bool { model.isReadOnly }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            topRow
            MokunPageHeader(
                title: model.draft.title.isEmpty ? String(localized: "New automation") : model.draft.title,
                framed: false
            ) {
                actions
            }
            if !model.pendingLines.isEmpty { AgentPendingNote(lines: model.pendingLines) }
            if let line = model.didNotRunLine { AgentDidNotRunNote(line: line) { model.checkNow() } }
        }
    }

    private var topRow: some View {
        HStack {
            MokunToolbarLabelButton(title: "Automations", systemImage: "chevron.left", action: onBack)
            Spacer(minLength: 0)
            if model.draft.savedName != nil, !locked {
                HStack(spacing: 8) {
                    Text(model.draft.paused ? String(localized: "Paused") : String(localized: "automation.active", defaultValue: "Active", comment: "Switch of an automation: on = it runs on its triggers, off = paused"))
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                    AgentPauseSwitch(isPaused: model.draft.paused, takesEffectAtOnce: true) { model.setPaused($0) }
                }
            }
            if model.draft.savedName != nil || locked {
                Button { model.runNow() } label: {
                    Label {
                        model.startsAfterSaving ? Text("Save and run") : Text("Run now")
                    } icon: {
                        Image(systemName: "play").accessibilityHidden(true)
                    }
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                .disabled(!model.canStartRun)
                .help(model.startsAfterSaving
                    ? String(localized: "Saves your changes, then runs the automation with its own permissions from Allowed when unattended. Nothing is asked first for what they cover.")
                    : String(localized: "Runs the saved automation now with its own permissions from Allowed when unattended. Nothing is asked first for what they cover."))
            }
        }
    }

    @ViewBuilder
    private var actions: some View {
        if locked {
            Button("Copy to Mokun") { model.copyToMokun() }
                .buttonStyle(MokunPrimaryButtonStyle())
                .disabled(model.draft.title.isEmpty)
        } else {
            if let problem = model.problem { hint(problem) }
            if model.hasUnsavedChanges { unsavedMark } else if model.showsSaved { savedMark }
            Button("Save") { model.save() }
                .buttonStyle(MokunPrimaryButtonStyle())
                .disabled(!model.canSave)
        }
    }

    private func hint(_ problem: AgentDraftProblem) -> some View {
        Button { onFix(problem) } label: {
            Label {
                Text(Self.text(for: problem))
            } icon: {
                MokunSymbolImage(name: "exclamationmark.circle", pointSize: MokunIconSize.inline, weight: .semibold)
                    .accessibilityHidden(true)
            }
            .font(MokunType.chrome(MokunType.caption, weight: .medium))
            .foregroundStyle(MokunTheme.warning)
            .frame(height: MokunControlSize.secondaryButton)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
    }

    private var unsavedMark: some View {
        HStack(spacing: 6) {
            Circle()
                .fill(MokunTheme.accent)
                .frame(width: 6, height: 6)
                .accessibilityHidden(true)
            Text("Unsaved changes")
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
        }
        .frame(height: MokunControlSize.secondaryButton)
        .accessibilityElement(children: .combine)
    }

    private var savedMark: some View {
        HStack(spacing: 6) {
            MokunSymbolImage(name: "checkmark", pointSize: MokunIconSize.tiny, weight: .semibold)
                .foregroundStyle(MokunTheme.success)
                .accessibilityHidden(true)
            Text("Saved")
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
        }
        .frame(height: MokunControlSize.secondaryButton)
        .accessibilityElement(children: .combine)
    }

    static func text(for problem: AgentDraftProblem) -> String {
        switch problem {
        case .name(let nameProblem): return nameProblem == .empty ? String(localized: "Add a title") : String(localized: "Fix the handle")
        case .title: return String(localized: "Add a title")
        case .instruction: return String(localized: "Add instructions")
        case .script: return String(localized: "Add a command")
        case .folderMissing: return String(localized: "Choose a folder")
        }
    }
}
