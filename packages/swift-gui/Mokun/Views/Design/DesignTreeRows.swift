import AppKit
import SwiftUI

/// A design under a folder (or loose): cover thumbnail, name, output type.
/// The open design wears the selected-row fill and stroke the chat list uses.
struct DesignTreeDesignRow: View {
    let project: ChatProject
    let caption: String
    /// Phosphor icon of the output type, shown while the cover has not loaded.
    let typeIconId: String
    /// The folder's colour for a design with none of its own.
    let fallbackColorId: String?
    let cover: NSImage?
    let isSelected: Bool
    /// Space before the cover: a nested design sits inside its folder's guide, a loose one lines up with the folder badges.
    var leading: CGFloat = DesignTreeMetrics.designPadding
    /// Rolled up from the design's chats (`sessionActivity`); idle when unknown.
    var status: SessionRowStatus = .idle
    /// A run of the design finished while it was not on screen (`unseenCompletions`).
    var isDone = false
    let onOpen: () -> Void

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        Button(action: onOpen) {
            HStack(spacing: DesignTreeMetrics.columnGap) {
                DesignTreeCover(
                    cover: cover,
                    typeIconId: typeIconId,
                    colorId: project.color ?? fallbackColorId
                )
                VStack(alignment: .leading, spacing: 1) {
                    Text(project.name)
                        .font(MokunType.chrome(MokunType.bodySmall, weight: isSelected ? .semibold : .medium))
                        .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
                        .lineLimit(1)
                    if !caption.isEmpty {
                        Text(caption)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 4)
                if status != .idle {
                    DesignTreeStatusMark(status: status)
                } else if isDone && !isSelected {
                    SessionRowStatusMark(status: status, isDone: true)
                } else if project.isPinned {
                    SidebarPinMark()
                }
            }
            .padding(.leading, leading)
            .padding(.trailing, DesignTreeMetrics.designPadding)
            .frame(height: DesignTreeMetrics.designRowHeight)
            .background(SidebarRowBackground(
                cornerRadius: MokunRadius.control,
                isSelected: isSelected,
                hoverFill: isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : .clear
            ))
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
        .accessibilityLabel(caption.isEmpty ? project.name : "\(project.name), \(caption)")
        .accessibilityValue([status.accessibilityValue, project.isPinned ? String(localized: "Pinned") : nil].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", "))
        .accessibilityHint(String(localized: "Open design"))
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

/// The 28 × 20 picture in front of a design's name: the runtime's cover when
/// it has one, else a tint of the design's colour with its output type's glyph.
struct DesignTreeCover: View {
    let cover: NSImage?
    let typeIconId: String
    let colorId: String?

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.thumbnail, style: .continuous)
        let palette = ProjectPalette.resolve(colorId)
        ZStack {
            if let cover {
                Image(nsImage: cover)
                    .resizable()
                    .scaledToFill()
            } else {
                LinearGradient(
                    colors: [palette.color.opacity(MokunOpacity.tintStrong), palette.color.opacity(MokunOpacity.tint)],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
                PhosphorGlyph(scalar: PhosphorIcons.resolve(typeIconId).scalar, size: MokunIconSize.inline)
                    .foregroundStyle(palette.color)
            }
        }
        .frame(width: DesignTreeMetrics.coverSize.width, height: DesignTreeMetrics.coverSize.height)
        .clipShape(shape)
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        .accessibilityHidden(true)
    }
}

/// Trailing status of a design or chat row: a spinner while a run is going, a
/// dot while it waits on the user, a warning mark after a failure.
struct DesignTreeStatusMark: View {
    let status: SessionRowStatus

    var body: some View {
        switch status {
        case .idle:
            EmptyView()
        case .running:
            MokunSpinner(size: .mini, tint: MokunTheme.accent)
                .help("Still generating a response")
        case .needsApproval:
            dot(help: String(localized: "Waiting for your approval"))
        case .needsInput:
            dot(help: String(localized: "Waiting for your answer"))
        case .failed(let error):
            Image(systemName: "exclamationmark.triangle.fill")
                .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                .help(error)
                .mokunStatus(.failed)
        }
    }

    private func dot(help: String) -> some View {
        Circle()
            .fill(MokunTheme.accentFill)
            .frame(width: MokunIconSize.statusDot, height: MokunIconSize.statusDot)
            .help(help)
    }
}

/// A chat of the open design: the sidebar's one-line chat row (title and status
/// mark, selection and hover fill) with the design tree's own menu.
struct DesignTreeChatRow: View {
    let session: SessionSummary
    let isSelected: Bool
    var status: SessionRowStatus = .idle
    let onOpen: () -> Void
    let onRename: () -> Void
    let onTogglePin: () -> Void
    let onArchive: () -> Void
    let onDelete: () -> Void

    var body: some View {
        SessionListRow(
            session: session,
            isSelected: isSelected,
            status: status,
            isRenaming: false,
            renameText: .constant(""),
            onTap: onOpen,
            onRenameCommit: {},
            onRenameCancel: {},
            onRenameStart: onRename,
            onDelete: onDelete,
            onTogglePin: onTogglePin,
            onToggleArchive: onArchive
        )
    }
}
