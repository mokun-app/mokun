import SwiftUI

/// The all-projects Library page's project filter: one chip per project that has files (icon, name, file count),
/// single select. The selected chip carries a ✕; tapping it or the chip again shows every project.
struct LibraryProjectFilter: View {
    let store: ProjectLibraryStore
    @Environment(ChatProjectStore.self) private var chatProjects

    var body: some View {
        FlowLayout(spacing: 8) {
            ForEach(store.projectChips) { chip in chipView(chip) }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Filter by project")
    }

    private func chipView(_ chip: LibraryCatalog.ProjectFileCount) -> some View {
        let project = chatProjects.project(with: chip.id)
        return MokunFilterChip(
            title: chip.name,
            count: chip.count,
            isSelected: store.projectFilter == chip.id,
            clearLabel: "Show all projects",
            onSelect: { store.projectFilter = $0 ? chip.id : nil }
        ) {
            ProjectIconBadge(
                iconId: project.flatMap(PhosphorIcons.displayId(for:)),
                colorId: project?.color,
                size: MokunIconSize.toolbar,
                glyphSize: MokunIconSize.toolbar * 0.66
            )
        }
    }
}
