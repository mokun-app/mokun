// Agents/AgentTriggerSheet.swift
// The "Add trigger" sheet: schedule (repeating, once, custom cron), new file
// in a folder and, in a code project, pull requests.

import AppKit
import SwiftUI

struct AgentTriggerSheet: View {
    let initial: AgentTrigger?
    let offersPullRequests: Bool
    let onDone: (AgentTrigger) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(MokunAPIService.self) private var apiService
    @State private var form: AgentTriggerDraft
    @State private var preview: AgentTriggerPreviewModel?

    /// `startsWith` makes a new trigger begin as that interval (a template that needs a date and time starts as "Once").
    init(initial: AgentTrigger?, startsWith: AgentScheduleEvery? = nil, offersPullRequests: Bool = false, onDone: @escaping (AgentTrigger) -> Void) {
        self.initial = initial
        self.offersPullRequests = offersPullRequests
        self.onDone = onDone
        let draft = initial == nil ? startsWith.map(AgentTriggerDraft.init(startingWith:)) : nil
        _form = State(initialValue: draft ?? AgentTriggerDraft(initial))
    }

    var body: some View {
        SettingsSheetScaffold(
            systemImage: "bolt",
            title: String(localized: "When should it run?"),
            subtitle: String(localized: "An automation can have several triggers. Calling it with @ always works."),
            minWidth: 760,
            minHeight: 460,
            content: {
                HStack(alignment: .top, spacing: 24) {
                    kindColumn.frame(width: 260)
                    detailPane.frame(maxWidth: .infinity, alignment: .leading)
                }
            },
            footer: {
                Spacer()
                Button("Cancel") { dismiss() }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                Button(initial == nil ? String(localized: "Add trigger") : String(localized: "Save trigger")) {
                    if let trigger = form.trigger {
                        onDone(trigger)
                        dismiss()
                    }
                }
                .buttonStyle(MokunPrimaryButtonStyle())
                .disabled(form.trigger == nil || !(preview?.allowsAdding(customSchedule: form.kind == .schedule && form.every == .cron) ?? true))
                .keyboardShortcut(.defaultAction)
            }
        )
        .onAppear {
            if preview == nil { preview = AgentTriggerPreviewModel(api: apiService) }
            preview?.update(form.trigger)
        }
        .onChange(of: form) { _, next in preview?.update(next.trigger) }
        .onDisappear { preview?.cancelPendingWork() }
    }

    // MARK: Kinds

    private var kindColumn: some View {
        VStack(alignment: .leading, spacing: 16) {
            group(String(localized: "You start it")) {
                staticTile(
                    title: String(localized: "@ in chat"),
                    caption: String(localized: "Always on")
                )
            }
            group(String(localized: "Time")) {
                kindTile(
                    .schedule,
                    title: String(localized: "Schedule"),
                    caption: String(localized: "Repeating, once or custom")
                )
            }
            group(String(localized: "When something happens")) {
                kindTile(
                    .folder,
                    title: String(localized: "New file in a folder"),
                    caption: String(localized: "When a file arrives")
                )
                if offersPullRequests || form.kind == .pullRequest {
                    kindTile(
                        .pullRequest,
                        title: String(localized: "Pull request"),
                        caption: String(localized: "On GitHub")
                    )
                }
            }
        }
    }

    private func group<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityAddTraits(.isHeader)
            content()
        }
    }

    private func tileShape() -> RoundedRectangle {
        RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
    }

    private func staticTile(title: String, caption: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
            Text(caption)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(tileShape().fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
    }

    private func kindTile(_ kind: AgentTriggerDraft.Kind, title: String, caption: String) -> some View {
        let isOn = form.kind == kind
        return Button { form.kind = kind } label: {
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                    Text(caption)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                if isOn {
                    MokunSymbolImage(name: "checkmark", pointSize: MokunIconSize.inline, weight: .bold)
                        .foregroundStyle(MokunTheme.accent)
                        .accessibilityHidden(true)
                }
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(tileShape().fill(isOn ? MokunTheme.accent.opacity(MokunOpacity.tint) : MokunTheme.panelBackground))
            .overlay(tileShape().stroke(isOn ? MokunTheme.accentFill.opacity(MokunOpacity.dimmed) : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .contentShape(tileShape())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    // MARK: Detail

    @ViewBuilder
    private var detailPane: some View {
        switch form.kind {
        case .schedule:
            settingsSection(
                String(localized: "Schedule"),
                subtitle: String(localized: "Runs on its own at the times you set.")
            ) {
                if let preview { AgentScheduleFields(form: $form, preview: preview) }
            }
        case .folder: folderFields
        case .pullRequest: AgentPullRequestFields(form: $form)
        }
    }

    // MARK: Folder

    private var folderFields: some View {
        settingsSection(
            String(localized: "New file in a folder"),
            subtitle: String(localized: "Runs when a new file lands in the folder.")
        ) {
            SettingsRow(
                title: String(localized: "Folder"),
                detail: form.folderPath.isEmpty ? String(localized: "No folder chosen.") : form.folderPath
            ) {
                Button("Choose…", action: chooseFolder)
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
            VStack(alignment: .leading, spacing: 8) {
                SettingsRowText(
                    title: String(localized: "Only files named"),
                    detail: String(localized: "Leave empty for every new file.")
                )
                TextField("", text: $form.pattern, prompt: Text(verbatim: "*.pdf"))
                    .mokunTextFieldChrome(monospaced: true)
                    .accessibilityLabel(String(localized: "Only files named"))
            }
            settingsNote(String(localized: "If several arrive shortly after each other, they become one run."))
            SettingsToggleRow(
                title: String(localized: "Include subfolders"),
                isOn: $form.recursive
            )
            MokunNoticeCard(tone: .info, title: String(localized: "Folder access"),
                systemImage: "info.circle") {
                Text("The folder is shared with the run automatically: it can read there, and change files only if you allow it under Allowed when unattended.")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            .settingsCardRole(.bare)
        }
    }

    private func chooseFolder() {
        if let url = MokunFolderPicker.choose(message: String(localized: "Choose the folder this automation watches.")) {
            form.folderPath = (url.path as NSString).abbreviatingWithTildeInPath
        }
    }
}
