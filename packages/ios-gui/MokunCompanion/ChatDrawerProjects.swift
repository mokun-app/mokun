import SwiftUI

/// One project in a list: its icon in its colour and its name, a chevron when the row opens a page of its own,
/// and an optional quiet action at the trailing edge (the archived list's "Restore").
struct DrawerProjectRow: View {
    let project: ChatProjectGroup
    var showsChevron = false
    var trailing: (title: String, run: () -> Void)?
    let action: () -> Void

    var body: some View {
        HStack(spacing: CompanionSpace.s8) {
            Button {
                Haptics.selection()
                action()
            } label: {
                HStack(spacing: DrawerMetrics.glyphSpacing) {
                    Image(systemName: ProjectAppearance.symbol(project.icon))
                        .companionFont(CompanionTheme.chrome(DrawerMetrics.glyphFont, weight: .regular))
                        .foregroundStyle(ProjectAppearance.color(project.color))
                        .frame(width: DrawerMetrics.glyph)
                        .accessibilityHidden(true)
                    Text(project.name)
                        .companionFont(CompanionTheme.chrome(DrawerMetrics.titleSize))
                        .foregroundStyle(CompanionTheme.ink)
                        .lineLimit(1)
                    Spacer(minLength: CompanionSpace.s0)
                    if project.pinned {
                        Image(systemName: "pin")
                            .companionFont(CompanionTheme.chrome(CompanionIconSize.caption))
                            .foregroundStyle(CompanionTheme.railInk)
                            .accessibilityLabel("Pinned")
                    }
                    if showsChevron {
                        Image(systemName: "chevron.right")
                            .companionFont(CompanionTheme.chrome(CompanionIconSize.chevron, weight: .semibold))
                            .foregroundStyle(CompanionTheme.inkMuted)
                    }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if let trailing {
                Button(trailing.title, action: trailing.run)
                    .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .medium))
                    .foregroundStyle(CompanionTheme.ink)
                    .buttonStyle(.plain)
            }
        }
        .padding(.vertical, DrawerMetrics.navPadding)
        .drawerRow()
        .contextMenu { ProjectActionButtons(project: project) }
    }
}

/// The drawer's projects page: every project (pinned first, then recent), "New project", and a row to the
/// archived ones. A long press edits, pins, archives or deletes one.
struct DrawerProjectsList: View {
    let onOpen: (String) -> Void
    let onArchived: () -> Void
    @EnvironmentObject private var api: CompanionAPI
    @State private var showNewProject = false

    var body: some View {
        let archived = api.archivedProjects
        List {
            Section {
                if CompanionTier.allows("createChatProject", on: api.surface) {
                    DrawerNavRow(title: String(localized: "New project"), systemImage: "plus") { showNewProject = true }
                }
            }
            Section {
                ForEach(api.projects) { project in
                    DrawerProjectRow(project: project, showsChevron: true) { onOpen(project.id) }
                }
            }
            if !archived.isEmpty {
                Section { DrawerCountRow(title: String(localized: "Archived projects"), action: onArchived) }
            }
        }
        .drawerList()
        .refreshable { await api.refreshSessions() }
        .sheet(isPresented: $showNewProject) { ProjectEditView(existing: nil) }
    }
}

/// A quiet link row, like the Archive row of the chat lists.
struct DrawerCountRow: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button {
            Haptics.selection()
            action()
        } label: {
            HStack(spacing: CompanionSpace.s8) {
                Text(title)
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.inkMuted)
                Spacer(minLength: CompanionSpace.s0)
            }
            .padding(.vertical, DrawerMetrics.rowPadding)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .drawerRow(top: DrawerMetrics.groupGap)
    }
}

/// The archived projects: each opens its page, and "Restore" brings it back to the list.
struct DrawerArchivedProjects: View {
    let onOpen: (String) -> Void
    @EnvironmentObject private var api: CompanionAPI
    @EnvironmentObject private var actions: ProjectActionModel

    var body: some View {
        List {
            Section {
                ForEach(api.archivedProjects) { project in
                    DrawerProjectRow(
                        project: project,
                        trailing: ProjectActionPolicy.actions(for: project, on: api.surface).contains(.restore)
                            ? (String(localized: "Restore"), { actions.perform(.restore, on: project, api: api) }) : nil
                    ) { onOpen(project.id) }
                }
            }
        }
        .drawerList()
        .refreshable { await api.refreshSessions() }
    }
}
