// ConnectorsPage.swift
// The Connectors destination: the app's master switch and the list of connectors, in the main area.

import SwiftUI

struct ConnectorsPage: View {
    var body: some View {
        ProjectSettingsHost { settings in
            ChatDestinationScaffold(
                title: ChatDestination.connectors.title,
                subtitle: String(localized: "Apps and services Mokun can use, like your calendar, a database or your issue tracker. Available in every chat; a project can add its own or turn them off."),
                scrolls: false
            ) {
                EmptyView()
            } content: {
                if let settings {
                    VStack(spacing: 0) {
                        SettingsPage(scrolls: false) { ProjectMcpSettings(model: settings, level: .app) }
                        MCPView().gatedBySwitch(settings.settings?.mcpEnabled ?? true)
                    }
                    // The pane views carry the inset of a Settings column; the page column has its own.
                    .padding(.horizontal, -ShellModalMetrics.contentInset)
                    .environment(\.settingsPaneTitle, ChatDestination.connectors.title)
                } else {
                    MokunSpinner().frame(maxWidth: .infinity).padding(.vertical, 16)
                }
            }
        }
    }
}
