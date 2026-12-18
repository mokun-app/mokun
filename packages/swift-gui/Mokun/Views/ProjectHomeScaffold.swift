import SwiftUI

/// The frame of a project home, the same for a chat project and a code workspace: a header, the segmented tabs
/// and the tab's content. Knowledge and Settings lay a section list beside one section that scrolls itself, so
/// the page takes the window's height; the other tabs scroll as a whole.
struct ProjectHomeScaffold<Header: View, Content: View>: View {
    let kind: ProjectKind
    /// The tab control's label of each tab (counts).
    let label: (ProjectHomeTab) -> String
    @ViewBuilder let header: () -> Header
    @ViewBuilder let content: () -> Content

    @Environment(MokunAppState.self) private var appState

    /// One column width for every tab, so the page does not jump when the tab changes.
    private static var pageMaxWidth: CGFloat { 1040 }

    private var tab: ProjectHomeTab { appState.projectHomeTab }
    private var scrollsAsWhole: Bool { tab.sections(for: kind).isEmpty }

    var body: some View {
        if scrollsAsWhole {
            ScrollView {
                page
                    .padding(.bottom, 48)
            }
            .scrollIndicators(.automatic)
        } else {
            page
                .padding(.bottom, 28)
        }
    }

    private var page: some View {
        VStack(alignment: .leading, spacing: 24) {
            header().frame(maxWidth: .infinity, alignment: .leading)
            tabs.frame(maxWidth: .infinity, alignment: .leading)
            content().frame(maxWidth: .infinity, alignment: .topLeading)
        }
        .frame(maxWidth: Self.pageMaxWidth, maxHeight: scrollsAsWhole ? nil : .infinity, alignment: .topLeading)
        .padding(.horizontal, 28)
        .padding(.top, 40)
        .windowAxisCentered()
    }

    /// Hugs its labels while they fit; a narrow column makes the control span it, the segments sharing the
    /// width in proportion to their labels, so none is cut off.
    private var tabs: some View {
        ViewThatFits(in: .horizontal) {
            tabControl(fillsWidth: false)
            tabControl(fillsWidth: true)
        }
    }

    private func tabControl(fillsWidth: Bool) -> some View {
        MokunSegmentedControl(
            segments: ProjectHomeTab.tabs(for: kind).map { tab in
                .init(value: tab, title: .verbatim(label(tab)), help: .verbatim(label(tab)))
            },
            selection: appState.projectHomeTab,
            scale: .settings,
            fillsWidth: fillsWidth,
            accessibilityLabel: "Project"
        ) { appState.projectHomeTab = $0 }
    }
}

/// A project home's header: the badge sits on the title's line, the actions on the trailing edge of that same row,
/// and an optional fact line (a path) under the title.
struct ProjectHomeHeader<Subtitle: View, Actions: View>: View {
    private static var badgeSize: CGFloat { MokunControlSize.heroButton - 4 }
    private static var gap: CGFloat { 12 }

    let iconId: String?
    let colorId: String?
    let name: String
    @ViewBuilder let subtitle: () -> Subtitle
    @ViewBuilder let actions: () -> Actions

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .center, spacing: Self.gap) {
                ProjectIconBadge(
                    iconId: iconId, colorId: colorId,
                    size: Self.badgeSize, glyphSize: MokunIconSize.large, emphasized: true
                )
                Text(name)
                    .mokunText(.displayTitle)
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(2)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                actions()
            }
            subtitle()
                .padding(.leading, Self.badgeSize + Self.gap)
        }
    }
}

extension ProjectHomeHeader where Subtitle == EmptyView {
    init(iconId: String?, colorId: String?, name: String, @ViewBuilder actions: @escaping () -> Actions) {
        self.init(iconId: iconId, colorId: colorId, name: name, subtitle: { EmptyView() }, actions: actions)
    }
}
