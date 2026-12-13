import SwiftUI

/// What a repo's row shows of its chats: the most urgent state among them, so a code chat running or waiting on
/// the user is visible without opening the repo. Read from the activity the Mac's code runtimes feed into the
/// phone's state.
enum CodeRepoActivity {
    static func indicator(
        for repo: CodeProject, sessions: [SessionSummary], activity: [String: CompanionSessionActivity]?
    ) -> CompanionSessionActivity.Indicator? {
        let ids = sessions.filter { $0.isCode && $0.projectId == repo.projectId }.map(\.id)
        return CompanionSessionActivity.indicator(for: ids, in: activity)
    }
}

/// The drawer's Code page: the repos the Mac offers for code chats. A quiet dot marks a repo whose code
/// runtime is up.
struct DrawerCodeList: View {
    let onOpen: (String) -> Void
    @EnvironmentObject private var api: CompanionAPI
    @EnvironmentObject private var catalog: CodeCatalog

    var body: some View {
        List {
            Section {
                ForEach(catalog.projects) { project in
                    DrawerCodeRow(
                        project: project,
                        indicator: CodeRepoActivity.indicator(
                            for: project, sessions: api.sessions, activity: api.state.sessionActivity)
                    ) { onOpen(project.projectId) }
                }
            } footer: {
                Text("These run on your \(api.hostKind.name).")
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
        }
        .drawerList()
        .refreshable {
            await api.refreshSessions()
            await catalog.refresh(using: api)
        }
    }
}

struct DrawerCodeRow: View {
    let project: CodeProject
    /// A chat of this repo is running or waiting on the user; it replaces the quiet "runtime is up" dot.
    var indicator: CompanionSessionActivity.Indicator?
    let action: () -> Void

    var body: some View {
        DrawerCodeLine(systemImage: "chevron.left.forwardslash.chevron.right", action: action) {
            HStack(spacing: CompanionSpace.s8) {
                Text(project.name)
                    .companionFont(CompanionTheme.chrome(DrawerMetrics.titleSize))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(1)
                if indicator != nil {
                    SessionActivityBadge(indicator: indicator)
                } else if project.live {
                    Circle()
                        .fill(CompanionTheme.success)
                        .frame(width: CompanionIconSize.statusDot, height: CompanionIconSize.statusDot)
                        .accessibilityLabel("Running")
                }
            }
        }
    }
}

/// One line of the drawer's Code section, built like a chat row (same type step and density) with
/// a glyph in front, so repos sit with the chats instead of above them in weight.
struct DrawerCodeLine<Title: View>: View {
    let systemImage: String
    let action: () -> Void
    @ViewBuilder let title: () -> Title

    var body: some View {
        Button {
            Haptics.selection()
            action()
        } label: {
            HStack(spacing: CompanionSpace.s10) {
                Image(systemName: systemImage)
                    .companionFont(CompanionTheme.chrome(CompanionIconSize.control, weight: .medium))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .frame(width: CompanionIconSize.large)
                    .accessibilityHidden(true)
                title()
                Spacer(minLength: CompanionSpace.s0)
            }
            .padding(.vertical, DrawerMetrics.rowPadding)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .drawerRow()
    }
}

/// One repo's page: a prominent New chat row, then its code chats.
struct DrawerCodeProjectChats: View {
    let projectId: String
    @EnvironmentObject private var api: CompanionAPI
    @EnvironmentObject private var catalog: CodeCatalog
    @Environment(\.chatShell) private var shell

    var body: some View {
        let layout = ChatsListLayout.make(sessions: api.sessions.filter(\.isCode), scope: .project(projectId))
        let project = catalog.project(id: projectId)
        List {
            Section {
                if let project {
                    DrawerNavRow(title: String(localized: "New chat in \(project.name)"), systemImage: "plus", isPrimary: true) {
                        shell.newCodeChat(project)
                    }
                }
            }
            ForEach(layout.rows) { ChatRow(session: $0) }
        }
        .drawerList()
        .refreshable { await api.refreshSessions() }
    }
}
