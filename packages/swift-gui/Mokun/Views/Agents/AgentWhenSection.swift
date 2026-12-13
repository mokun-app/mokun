// Agents/AgentWhenSection.swift
// "When it runs": the always-on @ row, one row per trigger and the button that adds one.
// Layout only; AgentEditorModel owns the triggers.

import SwiftUI

struct AgentWhenSection: View {
    @Bindable var model: AgentEditorModel
    @Binding var target: AgentTriggerTarget?

    private var locked: Bool { model.isReadOnly }

    var body: some View {
        settingsSection(
            String(localized: "When it runs"),
            subtitle: model.triggersEditable
                ? nil
                : String(localized: "In a code project an automation starts with @ only. Open Automations in the Chat tab to add a schedule.")
        ) {
            chatRow
            if model.triggersEditable {
                ForEach(Array(model.draft.triggers.enumerated()), id: \.offset) { index, trigger in
                    triggerRow(index: index, trigger: trigger)
                }
                if hasSchedule {
                    settingsNote(String(localized: "A run missed while your Mac slept or Mokun was closed is made up afterwards only until the next regular run is due; after that it is recorded as missed."))
                }
                if model.draft.triggers.contains(where: \.needsMokunRunning) {
                    LoginItemSettingsRow(detail: String(localized: "Schedules and folders only run while Mokun is running."))
                }
                if !locked { addRow }
            }
        }
    }

    private var hasSchedule: Bool {
        model.draft.triggers.contains { if case .schedule = $0 { return true } else { return false } }
    }

    private func isIncomplete(_ trigger: AgentTrigger) -> Bool {
        if case .folder(let folder) = trigger { return folder.path.trimmingCharacters(in: .whitespaces).isEmpty }
        return false
    }

    private var chatRow: some View {
        HStack(alignment: .center, spacing: 12) {
            icon("at", tint: MokunTheme.inkSecondary)
            SettingsRowText(title: String(localized: "In a chat"))
            Spacer(minLength: 16)
            Text("Always on")
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
        }
        .frame(minHeight: MokunControlSize.row)
    }

    private func triggerRow(index: Int, trigger: AgentTrigger) -> some View {
        let incomplete = isIncomplete(trigger)
        // A once trigger that already ran reads "done" in neutral ink; a kind the form cannot edit stays as it is.
        let spent = model.draft.spentTriggerIds.contains(trigger.id)
        let tint = incomplete ? MokunTheme.warning : (spent || !trigger.isEditable ? MokunTheme.inkSecondary : MokunTheme.accent)
        let editable = trigger.isEditable && !locked
        return HStack(alignment: .center, spacing: 12) {
            Button { if editable { target = .edit(index, trigger) } } label: {
                HStack(spacing: 12) {
                    icon(spent ? "checkmark.circle" : trigger.systemImage, tint: tint)
                    Text(incomplete ? String(localized: "Choose a folder…") : model.summary(of: trigger))
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(incomplete ? MokunTheme.warning : MokunTheme.ink)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    if spent {
                        Text("Done")
                            .font(MokunType.chrome(MokunType.caption, weight: .medium))
                            .foregroundStyle(MokunTheme.inkSecondary)
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help(trigger.isEditable ? String(localized: "Edit trigger") : String(localized: "This trigger is kept as it is."))
            if editable {
                Button("Edit") { target = .edit(index, trigger) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
            if !locked {
                AgentRemoveButton(
                    help: String(localized: "Remove trigger"),
                    label: String(localized: "Remove \(model.summary(of: trigger))"),
                    action: { model.removeTrigger(at: index) }
                )
            }
        }
        .frame(minHeight: MokunControlSize.row)
    }

    private var addRow: some View {
        HStack {
            Button { target = .new } label: {
                Label("Add schedule or folder…", systemImage: "plus")
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
            Spacer(minLength: 0)
        }
    }

    private func icon(_ name: String, tint: Color) -> some View {
        MokunSymbolImage(name: name, pointSize: MokunIconSize.control, weight: .medium)
            .foregroundStyle(tint)
            .frame(width: MokunControlSize.miniIcon + 4)
            .accessibilityHidden(true)
    }
}
