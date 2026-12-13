import SwiftUI

/// The Design preview's one docked panel: three fixed tabs (Change, Comments, History) over the tab's content.
/// Docked it sits beside the page in the inspector's chrome; on a window too narrow for both it lies over the
/// page's right edge (`DesignPageLayout`).
struct DesignPagePanel: View {
    let width: CGFloat
    var isOverlay = false
    let project: ChatProject
    let projects: ChatProjectStore

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        VStack(spacing: 0) {
            tabs
            MokunDivider(strength: .section)
            content
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        }
        .frame(width: width)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(MokunTheme.panelBackground)
        .overlay(alignment: .leading) {
            Rectangle().fill(MokunTheme.borderSoft.opacity(MokunOpacity.strong)).frame(width: 1)
        }
        .shadow(color: isOverlay ? MokunTheme.shadowInk.opacity(MokunOpacity.tint) : .clear, radius: 16, x: -4)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Page panel")
    }

    private var tabs: some View {
        DesignPanelTabBar()
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
    }

    @ViewBuilder
    private var content: some View {
        switch store.pagePanel.tab {
        case .change: DesignPanelChange(project: project, projects: projects)
        case .comments: DesignPanelComments()
        case .history: DesignPanelHistory()
        }
    }
}
