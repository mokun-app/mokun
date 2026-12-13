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
        let isSelected = store.projectFilter == chip.id
        return Button { store.projectFilter = isSelected ? nil : chip.id } label: { label(chip, isSelected: isSelected) }
            .buttonStyle(.plain)
    }

    private func label(_ chip: LibraryCatalog.ProjectFileCount, isSelected: Bool) -> some View {
        let project = chatProjects.project(with: chip.id)
        return MokunChip(
            isSelected: isSelected,
            onRemove: isSelected ? { store.projectFilter = nil } : nil,
            removeLabel: "Show all projects"
        ) {
            HStack(spacing: 6) {
                ProjectIconBadge(
                    iconId: project.flatMap(PhosphorIcons.displayId(for:)),
                    colorId: project?.color,
                    size: MokunIconSize.toolbar,
                    glyphSize: MokunIconSize.toolbar * 0.66
                )
                .accessibilityHidden(true)
                Text(verbatim: "\(chip.name) \(chip.count.formatted())")
                    .lineLimit(1)
            }
        }
    }
}
