import SwiftUI

/// The content area of a project home's Knowledge or Settings tab: the Settings window's category list on the
/// left, one section on the right that takes the rest of the width and the height and scrolls on its own. Where
/// the area is too narrow for both, the list becomes the menu the Settings window shows in its narrow state.
struct ProjectHomeSectionPage<Content: View>: View {
    let tab: ProjectHomeTab
    let projectId: String
    var kind: ProjectKind = .chat
    @ViewBuilder let content: (ProjectHomeSection) -> Content

    @Environment(MokunAppState.self) private var appState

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

    private var section: some View {
        content(selection)
            .id(selection)
            .environment(\.settingsPaneTitle, selection.paneTitle)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var sectionList: some View {
        ShellModalSidebar(label: tab.title) {
            ShellModalSidebarGroup {
                ForEach(tab.sections(for: kind)) { section in
                    ShellModalSidebarRow(
                        title: section.title,
                        systemImage: section.systemImage,
                        isSelected: section == selection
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
            options: tab.sections(for: kind).map { SettingsSegmentOption(value: $0, label: $0.title) },
            icon: { $0.systemImage }
        )
    }
}
