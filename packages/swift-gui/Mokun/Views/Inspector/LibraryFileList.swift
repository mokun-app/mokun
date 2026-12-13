import SwiftUI

/// The files as one list: a row per file, newest change first, optionally under a header per chat.
struct LibraryFileList<Row: View>: View {
    let entries: [ProjectArtifactEntry]
    /// Set: the rows sit under a header per chat instead of one run.
    var groups: [LibraryGrouping.Group]? = nil
    @ViewBuilder let row: (ProjectArtifactEntry) -> Row

    var body: some View {
        VStack(spacing: 0) {
            if let groups {
                ForEach(Array(groups.enumerated()), id: \.element.id) { index, group in
                    if index > 0 { MokunDivider() }
                    groupHeader(group)
                    ForEach(group.entries) { entry in
                        MokunDivider(strength: .hairline)
                        row(entry)
                    }
                }
            } else {
                ForEach(Array(entries.enumerated()), id: \.element.id) { index, entry in
                    if index > 0 { MokunDivider(strength: .hairline) }
                    row(entry)
                }
            }
        }
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid))
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous))
    }

    private func groupHeader(_ group: LibraryGrouping.Group) -> some View {
        HStack(spacing: 8) {
            Text(verbatim: group.title)
                .mokunTier(.group)
                .lineLimit(1)
                .truncationMode(.tail)
            Text(group.entries.count, format: .number)
                .mokunTier(.detail)
                .monospacedDigit()
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12)
        .frame(height: MokunControlSize.row)
        .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// One file of the list: kind tile, the name over "From … · date · size", and on the right whether it is in the
/// project, with the file's actions behind "…".
struct LibraryFileRow: View {
    let entry: ProjectArtifactEntry
    /// "From “chat” · date · size", worded by `LibraryCatalog.detailLine`.
    let detail: String
    let target: FileSaveTarget
    let keepAction: ArtifactKeepAction?
    var contextAction: ArtifactContextAction? = nil
    let canvasAction: (() -> Void)?
    let chatAction: (() -> Void)?
    let open: () -> Void

    @State private var isHovering = false

    private var artifact: InspectorArtifact { entry.inspectorArtifact }

    var body: some View {
        HStack(spacing: 12) {
            MokunIconTile(systemImage: artifact.kind.icon, size: MokunControlSize.compactIcon, tint: artifact.kind.tileTint)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.fileName)
                    .mokunTier(.row)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Text(verbatim: detail)
                    .mokunTier(.detail)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            state
            menu
        }
        .padding(.horizontal, 12)
        .frame(height: MokunControlSize.row + 20)
        .background(isHovering ? MokunTheme.accent.opacity(MokunOpacity.hoverFill) : Color.clear)
        .contentShape(Rectangle())
        .onHover { isHovering = $0 }
        .mokunTapAction(perform: open)
        .help(artifact.friendlyPath)
        .accessibilityLabel("\(entry.fileName), \(artifact.kind.label)")
        .mokunContextMenu { fileMenu }
    }

    private var fileMenu: some View {
        ArtifactFileMenu(
            artifact: artifact,
            designSessionId: entry.sessionId,
            canvasAction: canvasAction,
            chatAction: chatAction,
            keepAction: keepAction,
            contextAction: contextAction
        )
    }

    private var menu: some View {
        MokunToolbarMenu(help: "File actions") { fileMenu }
    }

    @ViewBuilder
    private var state: some View {
        HStack(spacing: 8) {
            if entry.isInContext {
                MokunChip(size: .compact) { Text("In context") }.fixedSize()
            }
            if entry.isKept {
                MokunChip(tone: .success, size: .compact) { Text(verbatim: target.stateTitle) }.fixedSize()
            } else if entry.file.isFromChat {
                Text(verbatim: FileSaveTarget.onlyInChat)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                if let keepAction, keepAction.kind == .keep {
                    InspectorPillButton(title: keepAction.shortTitle, systemImage: keepAction.systemImage, action: keepAction.perform)
                        .fixedSize()
                        .disabled(!keepAction.isEnabled)
                        .opacity(keepAction.isEnabled ? 1 : 0.5)
                        .help(keepAction.title)
                }
            }
        }
    }
}
