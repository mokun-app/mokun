import SwiftUI

/// Files: what this chat created, received or got from skills, as flat rows; the ones it kept carry the
/// "In project" / "In Library" tag, and a link below opens them where they were kept, named the same way. Keep
/// and Delete of a file live in its row's context menu and in the file's detail.
struct OverviewFilesSection: View {
    let catalog: ChatFileCatalog
    let designSessionId: String?
    /// The Chat tab links the files kept in the project; the Code tab keeps none.
    let isChatSurface: Bool
    /// Where kept files went: names the link to them.
    let keptTarget: FileSaveTarget
    let isOpen: Bool
    let onToggle: () -> Void
    let badge: (InspectorArtifact) -> String?
    let keepAction: (InspectorArtifact) -> ArtifactKeepAction?
    let onOpen: (InspectorArtifact) -> Void
    let onShowKept: () -> Void

    @State private var searchText = ""

    private static let searchThreshold = 8

    private var query: String {
        searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    private func matching(_ files: [InspectorArtifact]) -> [InspectorArtifact] {
        guard !query.isEmpty else { return files }
        return files.filter {
            $0.displayName.lowercased().contains(query) || $0.kind.label.lowercased().contains(query)
        }
    }

    var body: some View {
        let groups: [(title: String, files: [InspectorArtifact])] = [
            (String(localized: "Created"), matching(catalog.created)),
            (String(localized: "Skill output"), matching(catalog.skillOutput)),
            (String(localized: "Uploaded"), matching(catalog.uploaded))
        ].filter { !$0.files.isEmpty }
        MokunSectionHeader(title: String(localized: "Files"), count: catalog.chatFiles.count, isOpen: isOpen, onToggle: onToggle)
        if isOpen {
            if catalog.chatFiles.count > Self.searchThreshold {
                OverviewSearchField(text: $searchText)
            }
            ForEach(groups, id: \.title) { group in
                if groups.count > 1 {
                    MokunGroupLabel(title: group.title)
                }
                fileRows(group.files)
            }
            if groups.isEmpty {
                MokunEmptyState(compact: "No files match “\(searchText)”.")
            }
            if isChatSurface, !catalog.keptByChat.isEmpty {
                keptLink
            }
        }
    }

    /// The files this chat kept, where they were kept: named like their tag, so one place has one name.
    private var keptLink: some View {
        Button(action: onShowKept) {
            HStack(spacing: 4) {
                Text(keptTarget.showTitle)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                MokunSymbolImage(name: "chevron.right", pointSize: MokunIconSize.chevron, weight: .bold)
            }
            .foregroundStyle(MokunTheme.inkMuted)
            .frame(minHeight: MokunPanelListMetrics.headerHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func fileRows(_ files: [InspectorArtifact]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(files) { artifact in
                ArtifactFileRow(
                    artifact: artifact,
                    badge: badge(artifact),
                    keepAction: keepAction(artifact),
                    designSessionId: designSessionId,
                    action: { onOpen(artifact) }
                )
                .transition(.mokunAppear)
            }
        }
    }
}
