import SwiftUI

/// The content area of a project home's Knowledge or Settings tab: the Settings window's category list on the
/// left, one section on the right that takes the rest of the width and the height and scrolls on its own. Where
/// the area is too narrow for both, the list becomes the menu the Settings window shows in its narrow state.
struct ProjectHomeSectionPage<Content: View>: View {
    let tab: ProjectHomeTab
    let projectId: String
    @ViewBuilder let content: (ProjectHomeSection) -> Content

    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService

    private var selection: ProjectHomeSection {
        appState.projectHomeSections.section(of: tab, in: projectId) ?? .instructions
    }

    var body: some View {
        GeometryReader { geometry in
            if ProjectHomeLayout.showsSectionList(contentWidth: geometry.size.width) {
                HStack(alignment: .top, spacing: 20) {
                    sectionList
                    section
                }
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    sectionMenu
                        .padding(.horizontal, ShellModalMetrics.contentInset)
                    section
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// The project decides something in `section` itself.
    private func deviates(_ section: ProjectHomeSection) -> Bool {
        guard !apiService.currentSwitchOrigins.overridden(section.switchKeys).isEmpty else {
            switch section {
            case .mcp: return apiService.cachedMcpServers?.contains { $0.projectEnabled == false } == true
            case .skills: return apiService.cachedSkills?.contains { $0.projectEnabled == false } == true
            default: return false
            }
        }
        return true
    }

    private var section: some View {
        content(selection)
            .id(selection)
            .environment(\.settingsPaneTitle, selection.paneTitle)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var sectionList: some View {
        ShellModalSidebar(label: tab.title) {
            ShellModalSidebarGroup {
                ForEach(tab.sections(for: appState.projectHomeKind)) { section in
                    ShellModalSidebarRow(
                        title: section.title,
                        systemImage: section.systemImage,
                        isSelected: section == selection,
                        isMarked: deviates(section)
                    ) {
                        appState.showProjectHomeSection(section)
                    }
                }
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous))
    }

    private var sectionMenu: some View {
        SettingsMenuButton(
            label: tab.title,
            selection: Binding(get: { selection }, set: { appState.showProjectHomeSection($0) }),
            options: tab.sections(for: appState.projectHomeKind).map { SettingsSegmentOption(value: $0, label: $0.title) },
            icon: { $0.systemImage }
        )
    }
}
