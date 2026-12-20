import SwiftUI

/// Per-project settings of the Settings window's project group. Stored in the
/// project's `.mokun/settings.json`; the app-wide slice is the first group.
extension SettingsView {
    @ViewBuilder
    func projectLayout(_ pane: CustomizePane, settings: AppSettings) -> some View {
        if pane.hasResourceView {
            // Sits above the pane's own list (memories, servers, skills, docs).
            SettingsPage(scrolls: false) {
                projectContent(pane, settings: settings)
            }
        } else {
            SettingsPage {
                projectContent(pane, settings: settings)
            }
            .overlay(alignment: .topTrailing) { statusOverlay }
        }
    }

    @ViewBuilder
    func projectContent(_ pane: CustomizePane, settings s: AppSettings) -> some View {
        switch pane {
        case .memory:
            ProjectMemorySettings(model: viewModel)
        case .index:
            ProjectIndexSettings(model: viewModel)
        case .security:
            shellSandboxSection(s)
            supplyChainSection(s)
            projectHooksSection
            skillHookApprovalsSection
        case .mcp:
            ProjectMcpSettings(model: viewModel)
        case .skills:
            ProjectSkillsSettings(model: viewModel)
        case .docsync:
            settingsSection(pane.title) {
                SettingsToggleRow(
                    title: String(localized: "Fetch docs for this project's stack"),
                    detail: String(localized: "Mokun detects the libraries and versions this project uses and downloads their documentation, so the agent looks things up in the right docs instead of guessing from memory."),
                    isOn: binding(\.docSyncEnabled)
                )
            }
        }
    }
}

extension CustomizePane {
    /// Panes whose settings sit above an existing list view.
    var hasResourceView: Bool {
        switch self {
        case .memory, .index, .mcp, .skills, .docsync: return true
        case .security: return false
        }
    }
}
