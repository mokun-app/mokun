import SwiftUI

/// The archived chat projects on the Archive page: hidden from the sidebar, their automations paused, nothing
/// deleted. Restore puts a project back in the lists; Delete asks the same question the sidebar does.
struct ArchivedProjectsSection: View {
    let projects: [ChatProject]

    @Environment(MokunAppState.self) private var appState
    @Environment(ChatProjectStore.self) private var chatProjects
    @State private var deleteCandidate: ChatProject?

    var body: some View {
        VStack(spacing: 0) {
            ForEach(projects) { project in
                if project.id != projects.first?.id { MokunDivider() }
                row(project)
            }
        }
        .chatProjectDeleteAlert($deleteCandidate)
    }

    private func row(_ project: ChatProject) -> some View {
        HStack(spacing: 12) {
            ProjectIconBadge(
                iconId: PhosphorIcons.displayId(for: project), colorId: project.color,
                size: 28, glyphSize: MokunIconSize.tiny
            )
            VStack(alignment: .leading, spacing: 2) {
                Text(project.name)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.tail)
                if let line = archivedLine(project) {
                    Text(line)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            Button("Restore") { restore(project) }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            Button("Delete…", role: .destructive) { deleteCandidate = project }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
        .padding(.vertical, 10)
        .accessibilityElement(children: .contain)
    }

    private func archivedLine(_ project: ChatProject) -> String? {
        guard let at = project.archivedAt, at > 0 else { return nil }
        let date = Date(timeIntervalSince1970: at > 1_000_000_000_000 ? at / 1000 : at)
        return String(localized: "Archived \(date.formatted(date: .abbreviated, time: .omitted))")
    }

    private func restore(_ project: ChatProject) {
        ModeSwitchCoordinator.restoreArchivedChatProject(project, appState: appState, chatProjects: chatProjects)
    }
}
