import SwiftUI

/// Per-project settings of the Settings window's project group. Stored in the
/// project's `.mokun/settings.json`; the app-wide slice is the first group.
extension SettingsView {
    @ViewBuilder
    func projectLayout(_ pane: CustomizePane) -> some View {
        if pane.hasResourceView {
            // Sits above the pane's own list (memories, servers, skills, docs).
            SettingsPage(scrolls: false) {
                projectContent(pane)
            }
        } else {
            SettingsPage {
                projectContent(pane)
            }
            .overlay(alignment: .topTrailing) { statusOverlay }
        }
    }

    @ViewBuilder
    func projectContent(_ pane: CustomizePane) -> some View {
        switch pane {
        case .memory:
            ProjectMemorySettings(model: viewModel)
        case .index:
            ProjectIndexSettings(model: viewModel)
        case .mcp:
            ProjectMcpSettings(model: viewModel)
        case .skills:
            ProjectSkillsSettings(model: viewModel)
        // Their pages sit on a project's home.
        case .hooks, .security, .docsync:
            EmptyView()
        }
    }
}

extension CustomizePane {
    /// Panes whose settings sit above an existing list view.
    var hasResourceView: Bool {
        switch self {
        case .memory, .index, .mcp, .skills: return true
        case .hooks, .security, .docsync: return false
        }
    }
}
