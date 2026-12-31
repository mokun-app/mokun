// Agents/AgentPullRequestFields.swift
// The pull request half of the trigger sheet: what starts a run and whose pull requests count.
// Layout only; the runtime watches GitHub.

import SwiftUI

struct AgentPullRequestFields: View {
    @Binding var form: AgentTriggerDraft

    var body: some View {
        settingsSection(
            String(localized: "Pull request"),
            subtitle: String(localized: "Each run gets its own worktree with the pull request’s state.")
        ) {
            SettingsRow(title: String(localized: "Run when")) { EmptyView() }
            ForEach(AgentPullRequestOccasion.allCases, id: \.self) { occasion in
                SettingsToggleRow(title: occasion.title, isOn: isOn(occasion))
            }
            settingsSegmentedRow(
                String(localized: "Pull requests"),
                selection: $form.onlyMine,
                options: [
                    SettingsSegmentOption(value: false, label: String(localized: "Everyone’s")),
                    SettingsSegmentOption(value: true, label: String(localized: "Only mine"))
                ]
            )
            settingsNote(String(localized: "It never merges. Comments count only from people who may write to the repository. If a check fails again after a fix, it stops and asks you."))
        }
    }

    private func isOn(_ occasion: AgentPullRequestOccasion) -> Binding<Bool> {
        Binding(
            get: { form.occasions.contains(occasion) },
            set: { on in
                if on { form.occasions.insert(occasion) } else { form.occasions.remove(occasion) }
            }
        )
    }
}
