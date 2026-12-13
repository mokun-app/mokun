import SwiftUI

/// One project's page: a "New chat in <name>" row that starts a draft in it (an archived project offers
/// "Restore" instead), what the project holds (purpose, instructions, files in context), then its chats.
struct DrawerProjectPage: View {
    let projectId: String
    @EnvironmentObject private var api: CompanionAPI
    @EnvironmentObject private var actions: ProjectActionModel
    @Environment(\.chatShell) private var shell
    /// The project's instructions, read from the Mac when the page opens.
    @State private var instructions: String?

    var body: some View {
        let project = api.projects.first { $0.id == projectId } ?? api.archivedProjects.first { $0.id == projectId }
        let layout = ChatsListLayout.make(sessions: api.sessions, scope: .project(projectId))
        List {
            if let project {
                Section { entryRow(project) }
                knowledge(project)
            }
            ForEach(layout.rows) { ChatRow(session: $0) }
            if layout.showsArchiveRow { DrawerArchiveRow() }
        }
        .drawerList()
        .refreshable {
            await api.refreshSessions()
            instructions = await api.getProject(id: projectId)?.instructions
        }
        .task(id: projectId) { instructions = await api.getProject(id: projectId)?.instructions }
    }

    @ViewBuilder
    private func entryRow(_ project: ChatProjectGroup) -> some View {
        if project.archived {
            if ProjectActionPolicy.actions(for: project, on: api.surface).contains(.restore) {
                DrawerNavRow(title: String(localized: "Restore project"), systemImage: "tray.and.arrow.up") {
                    actions.perform(.restore, on: project, api: api)
                }
            }
        } else {
            DrawerNavRow(title: String(localized: "New chat in \(project.name)"), systemImage: "plus", isPrimary: true) {
                shell.newChat(DraftProject(project))
            }
        }
    }

    /// What the project holds, as its record states it; nothing is derived on the phone.
    @ViewBuilder
    private func knowledge(_ project: ChatProjectGroup) -> some View {
        let text = instructions?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let canEdit = ProjectActionPolicy.actions(for: project, on: api.surface).contains(.edit)
        if !project.purpose.isEmpty || !text.isEmpty || project.fileCount > 0 || project.pinned || canEdit {
            Section {
                ChatGroupHeaderRow(title: String(localized: "Knowledge"))
                if !project.purpose.isEmpty { note(project.purpose) }
                if !text.isEmpty || canEdit {
                    Button {
                        if canEdit { actions.perform(.edit, on: project, api: api) }
                    } label: {
                        VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                            Text("Instructions")
                                .companionFont(CompanionTheme.chrome(DrawerMetrics.titleSize))
                                .foregroundStyle(CompanionTheme.ink)
                            Text(text.isEmpty ? String(localized: "None yet") : text)
                                .companionFont(CompanionTheme.chrome(CompanionType.label))
                                .foregroundStyle(CompanionTheme.inkMuted)
                                .lineLimit(3)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.vertical, DrawerMetrics.rowPadding)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .drawerRow()
                }
                if project.fileCount > 0 { countLine(String(localized: "Files in context"), project.fileCount) }
                if project.pinned {
                    Label("Pinned", systemImage: "pin.fill")
                        .companionFont(CompanionTheme.chrome(CompanionType.label))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .padding(.vertical, DrawerMetrics.rowPadding)
                        .drawerRow()
                }
            }
        }
    }

    private func note(_ text: String) -> some View {
        Text(text)
            .companionFont(CompanionTheme.chrome(CompanionType.label))
            .foregroundStyle(CompanionTheme.inkSecondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, DrawerMetrics.rowPadding)
            .drawerRow()
    }

    private func countLine(_ title: String, _ count: Int) -> some View {
        HStack {
            Text(title)
                .companionFont(CompanionTheme.chrome(CompanionType.label))
                .foregroundStyle(CompanionTheme.inkSecondary)
            Spacer(minLength: CompanionSpace.s0)
            Text(count.formatted())
                .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .medium))
                .foregroundStyle(CompanionTheme.inkMuted)
        }
        .padding(.vertical, DrawerMetrics.rowPadding)
        .drawerRow()
    }
}
