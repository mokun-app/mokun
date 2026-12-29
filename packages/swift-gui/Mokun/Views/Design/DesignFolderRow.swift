import SwiftUI

/// Measures of the Design sidebar tree: folder → design → chat. Every inset is
/// derived from the folder row's columns so the three levels stay on one grid
/// (chevron, badge, name) and the indent guides run through the badge and
/// the cover thumbnail.
enum DesignTreeMetrics {
    static let folderRowHeight: CGFloat = MokunControlSize.row
    static let designRowHeight: CGFloat = MokunControlSize.toolbarIcon + 8
    static let chatRowHeight: CGFloat = MokunControlSize.treeRow
    static let chevronColumn: CGFloat = 20
    static let badgeSize: CGFloat = 22
    static let rowPadding: CGFloat = 4
    static let columnGap: CGFloat = 8
    static let coverSize = CGSize(width: 28, height: 20)
    /// Where the badge sits, and the hairline through its centre.
    static let badgeX: CGFloat = rowPadding + chevronColumn
    static let folderGuideX: CGFloat = badgeX + badgeSize / 2
    /// Design rows start right of the guide; their cover is the next column.
    static let designInset: CGFloat = badgeX + badgeSize + 2
    static let designPadding: CGFloat = 8
    static let chatPadding: CGFloat = 8

    /// Where a design's name starts, given the row's left edge and the space
    /// before its cover; the chats below it start their text there too.
    static func nameX(rowLeft: CGFloat, leading: CGFloat) -> CGFloat {
        rowLeft + leading + coverSize.width + columnGap
    }
}

/// A design folder in the sidebar tree: chevron, badge in the folder's colour, name and, for a pinned folder,
/// the sidebar's one trailing pin. Hover swaps the pin for "New design" and the actions menu.
struct DesignFolderRow: View {
    let folder: DesignFolder
    let designCount: Int
    let isExpanded: Bool
    let onToggle: () -> Void
    /// Starts a design in this folder.
    let onNewDesign: () -> Void
    /// Folder actions beyond "New design" (rename, pin, delete); nil hides the item.
    var onTogglePin: (() -> Void)? = nil
    var onRename: (() -> Void)? = nil
    var onDesignSystem: (() -> Void)? = nil
    var onDelete: (() -> Void)? = nil
    /// A design is being dragged over the folder.
    var isDropTarget = false
    /// What the designs hidden in a closed folder are doing.
    var mark = DesignRunMark()

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        HStack(spacing: 0) {
            Image(systemName: "chevron.right")
                .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                .rotationEffect(.degrees(isExpanded ? 90 : 0))
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: DesignTreeMetrics.chevronColumn, height: DesignTreeMetrics.folderRowHeight)
                .accessibilityHidden(true)
            ProjectIconBadge(
                iconId: folder.icon ?? PhosphorIcons.defaultId,
                colorId: folder.color,
                size: DesignTreeMetrics.badgeSize,
                glyphSize: MokunIconSize.tiny
            )
            Text(folder.name)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.tail)
                .padding(.leading, DesignTreeMetrics.columnGap)
            Spacer(minLength: 6)
            trailing
        }
        .padding(.leading, DesignTreeMetrics.rowPadding)
        .padding(.trailing, 6)
        .frame(height: DesignTreeMetrics.folderRowHeight)
        .background(
            shape
                .fill(isDropTarget ? MokunTheme.accent.opacity(MokunOpacity.tint) : (isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : Color.clear))
                .overlay(shape.stroke(isDropTarget ? MokunTheme.accentFill.opacity(MokunOpacity.dimmed) : Color.clear, lineWidth: 1))
        )
        .contentShape(shape)
        .mokunTapAction(perform: onToggle)
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isExpanded)
        .animation(MokunMotion.quick, value: isHovered)
        .mokunContextMenu { menuItems }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(folder.name)
        .accessibilityValue([isExpanded ? String(localized: "Expanded") : String(localized: "Collapsed"), folder.isPinned ? String(localized: "Pinned") : nil].compactMap { $0 }.joined(separator: ", "))
        .accessibilityHint(String(localized: "\(designCount) designs"))
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(named: isExpanded ? String(localized: "Collapse") : String(localized: "Expand"), onToggle)
        .accessibilityAction(named: String(localized: "New design in \(folder.name)"), onNewDesign)
    }

    @ViewBuilder
    private var trailing: some View {
        if isHovered {
            HStack(spacing: 0) {
                MokunToolbarButton(
                    systemImage: "plus",
                    help: "New design in \(folder.name)",
                    size: MokunControlSize.miniIcon,
                    action: onNewDesign
                )
                MokunMenuButton(content: { menuItems }) {
                    MokunSymbolImage(name: "ellipsis", pointSize: MokunIconSize.control, weight: .semibold)
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                        .contentShape(Rectangle())
                }
                .help(String(localized: "Project actions"))
                .accessibilityLabel(String(localized: "Project actions"))
            }
        } else if mark.status != .idle {
            DesignTreeStatusMark(status: mark.status)
        } else if mark.isDone {
            SessionRowStatusMark(status: mark.status, isDone: true)
        } else if folder.isPinned {
            SidebarPinMark()
        }
    }

    @ViewBuilder
    private var menuItems: some View {
        Button(action: onNewDesign) {
            Label("New design here", systemImage: "plus")
        }
        Button(action: onToggle) {
            Label(isExpanded ? String(localized: "Collapse") : String(localized: "Expand"), systemImage: isExpanded ? "chevron.up" : "chevron.down")
        }
        if let onRename {
            Button(action: onRename) { Label("Rename…", mokunSymbol: MokunSymbol.edit) }
        }
        if let onDesignSystem {
            Button(action: onDesignSystem) { Label("Design system…", systemImage: "swatchpalette") }
        }
        if let onTogglePin {
            Button(action: onTogglePin) {
                Label(folder.isPinned ? String(localized: "Unpin") : String(localized: "Pin"), systemImage: folder.isPinned ? "pin.slash" : "pin")
            }
        }
        if let onDelete {
            Divider()
            Button(role: .destructive, action: onDelete) { Label("Delete project…", systemImage: "trash") }
        }
    }
}
