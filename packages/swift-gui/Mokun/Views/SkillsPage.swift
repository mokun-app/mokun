// SkillsPage.swift
// The Skills destination: the app's master switch and the list of installed skills, in the main area.

import SwiftUI

struct SkillsPage: View {
    var body: some View {
        ProjectSettingsHost { settings in
            ChatDestinationScaffold(
                title: ChatDestination.skills.title,
                subtitle: String(localized: "Ready-made know-how Mokun picks up for a task. Available in every chat; a project can add its own or turn them off."),
                scrolls: false
            ) {
                EmptyView()
            } content: {
                if let settings {
                    VStack(spacing: 0) {
                        SettingsPage(scrolls: false) { ProjectSkillsSettings(model: settings, level: .app) }
                        SkillsView().gatedBySwitch(settings.settings?.skillsEnabled ?? true)
                    }
                    // The pane views carry the inset of a Settings column; the page column has its own.
                    .padding(.horizontal, -ShellModalMetrics.contentInset)
                    .environment(\.settingsPaneTitle, ChatDestination.skills.title)
                } else {
                    MokunSpinner().frame(maxWidth: .infinity).padding(.vertical, 16)
                }
            }
        }
    }
}
