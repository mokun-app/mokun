import SwiftUI

/// Where the drawer is: its first page, the projects list (and the archived ones), one project's page, or the code pages.
enum DrawerRoute: Equatable {
    case root, projects, archivedProjects, project(String), code, codeProject(String)
}

/// The side drawer: a search field, the navigation rows and the chats on top, the Mac and Settings pinned
/// below. Typing in the field searches in place.
struct ChatDrawerView: View {
    let host: CompanionHost
    @EnvironmentObject private var api: CompanionAPI
    @EnvironmentObject private var codeCatalog: CodeCatalog
    @State private var query = ""
    @State private var scope: CompanionSearchScope = .all
    @State private var route: DrawerRoute = .root
    @StateObject private var projectActions = ProjectActionModel()

    private var isSearching: Bool { !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        VStack(spacing: CompanionSpace.s0) {
            if route == .root {
                DrawerSearchField(text: $query)
            } else {
                DrawerBackBar(title: title(of: route), back: { withAnimation(.snappy) { route = parent(of: route) } }) {
                    if case .project(let id) = route, let project = openProject(id) {
                        Menu {
                            ProjectActionButtons(project: project)
                        } label: {
                            Image(systemName: "ellipsis")
                                .companionFont(CompanionTheme.chrome(CompanionIconSize.title, weight: .semibold))
                                .foregroundStyle(CompanionTheme.ink)
                                .hitTarget()
                        }
                        .accessibilityLabel("Project actions")
                    }
                }
            }
            content
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            DrawerAccountRow(host: host)
        }
        .background(CompanionTheme.sidebarBackground.ignoresSafeArea())
        .environmentObject(projectActions)
        .modifier(ProjectActionsHost(model: projectActions))
        .onChange(of: api.projectCatalog) { _, catalog in
            // A project deleted from its own page leaves nothing to show there.
            if case .project(let id) = route, catalog != nil, openProject(id) == nil { route = .projects }
        }
    }

    private func openProject(_ id: String) -> ChatProjectGroup? {
        api.projects.first { $0.id == id } ?? api.archivedProjects.first { $0.id == id }
    }

    @ViewBuilder
    private var content: some View {
        if isSearching {
            DrawerSearchResults(query: query, scope: $scope) { projectId in
                query = ""
                route = .project(projectId)
            }
        } else {
            switch route {
            case .root:
                DrawerChatList(
                    onProjects: { withAnimation(.snappy) { route = .projects } },
                    onCode: { withAnimation(.snappy) { route = .code } })
            case .projects:
                DrawerProjectsList(
                    onOpen: { id in withAnimation(.snappy) { route = .project(id) } },
                    onArchived: { withAnimation(.snappy) { route = .archivedProjects } })
            case .archivedProjects:
                DrawerArchivedProjects { id in withAnimation(.snappy) { route = .project(id) } }
            case .project(let id):
                DrawerProjectPage(projectId: id)
            case .code:
                DrawerCodeList { id in withAnimation(.snappy) { route = .codeProject(id) } }
            case .codeProject(let id):
                DrawerCodeProjectChats(projectId: id)
            }
        }
    }

    private func title(of route: DrawerRoute) -> String {
        switch route {
        case .root: return ""
        case .projects: return String(localized: "Projects")
        case .archivedProjects: return String(localized: "Archived projects")
        case .project(let id): return openProject(id)?.name ?? String(localized: "Project")
        case .code: return String(localized: "Code")
        case .codeProject(let id): return codeCatalog.project(id: id)?.name ?? String(localized: "Project")
        }
    }

    /// A project opened from search or the list goes back to the projects list; a repo back to the Code page.
    private func parent(of route: DrawerRoute) -> DrawerRoute {
        switch route {
        case .root, .projects, .code: return .root
        case .archivedProjects, .project: return .projects
        case .codeProject: return .code
        }
    }
}

/// The rounded search field at the drawer's top.
struct DrawerSearchField: View {
    @Binding var text: String
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: CompanionSpace.s8) {
            Image(systemName: "magnifyingglass")
                .companionFont(CompanionTheme.chrome(CompanionIconSize.toolbar, weight: .medium))
                .foregroundStyle(CompanionTheme.inkMuted)
                .accessibilityHidden(true)
            TextField("", text: $text, prompt: Text("Search chats, projects and files").foregroundColor(CompanionTheme.inkMuted))
                .companionFont(CompanionTheme.chrome(CompanionType.body))
                .foregroundStyle(CompanionTheme.ink)
                .tint(CompanionTheme.ink)
                .focused($focused)
                .submitLabel(.search)
                .autocorrectionDisabled()
            if !text.isEmpty {
                Button {
                    text = ""
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .companionFont(CompanionTheme.chrome(CompanionIconSize.title))
                        .foregroundStyle(CompanionTheme.inkMuted)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear")
            }
        }
        .padding(.horizontal, CompanionSpace.s14)
        .padding(.vertical, CompanionSpace.s12)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.composer, style: .continuous)
                .fill(CompanionTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.composer, style: .continuous)
                        .stroke(CompanionTheme.borderSoft, lineWidth: 1)
                )
        )
        .padding(.horizontal, CompanionSpace.s16)
        .padding(.top, CompanionSpace.s8)
        .padding(.bottom, CompanionSpace.s4)
    }
}

/// The pushed pages' header: back and the page title.
struct DrawerBackBar<Trailing: View>: View {
    let title: String
    let back: () -> Void
    @ViewBuilder var trailing: () -> Trailing

    var body: some View {
        HStack(spacing: CompanionSpace.s8) {
            Button {
                Haptics.selection()
                back()
            } label: {
                Image(systemName: "chevron.backward")
                    .companionFont(CompanionTheme.chrome(CompanionIconSize.title, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                    .hitTarget()
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Back")
            Text(title)
                .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                .foregroundStyle(CompanionTheme.ink)
                .lineLimit(1)
            Spacer(minLength: CompanionSpace.s0)
            trailing()
        }
        .padding(.horizontal, CompanionSpace.s12)
        .padding(.vertical, CompanionSpace.s4)
    }
}

/// The pinned bottom row: the connected computer (its menu switches or adds one) and the Settings gear.
struct DrawerAccountRow: View {
    let host: CompanionHost
    @EnvironmentObject private var api: CompanionAPI
    @Environment(\.chatShell) private var shell

    var body: some View {
        HStack(spacing: CompanionSpace.s8) {
            Circle()
                .fill(statusColor)
                .frame(width: CompanionIconSize.statusDot, height: CompanionIconSize.statusDot)
                .accessibilityHidden(true)
            MacPickerMenu(current: host)
                .companionFont(CompanionTheme.chrome(CompanionType.body, weight: .medium))
                .foregroundStyle(CompanionTheme.ink)
            Spacer(minLength: CompanionSpace.s8)
            Button {
                Haptics.tap()
                shell.present(.settings)
            } label: {
                Image(systemName: "gearshape")
                    .companionFont(CompanionTheme.chrome(CompanionIconSize.toolbar))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .hitTarget()
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Settings")
        }
        .padding(.leading, DrawerMetrics.inset)
        .padding(.trailing, CompanionSpace.s12)
        .padding(.vertical, CompanionSpace.s6)
        .overlay(alignment: .top) { CompanionTheme.borderSoft.frame(height: 1) }
    }

    private var statusColor: Color {
        switch api.status {
        case .connected: return CompanionTheme.success
        case .connecting, .idle: return CompanionTheme.warning
        case .failed: return CompanionTheme.danger
        }
    }
}
