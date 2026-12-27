import SwiftUI

/// Measures of the sidebar's project tree (Chat's and Code's): the chat rows of an unfolded project are inset so their
/// titles start on edge B, the column of the navigation labels.
enum ProjectTreeMetrics {
    static let rowHeight: CGFloat = SessionListMetrics.rowHeight
    static let blockGap: CGFloat = 2
    /// A folded project with its share of the gaps around it.
    static let blockHeight: CGFloat = rowHeight + blockGap
    static let chevronColumn: CGFloat = 14
    static let badgeSize: CGFloat = 22
    static let gap: CGFloat = 6
    /// A project home's run rows sit this far in from the list's edge.
    static let chatInset: CGFloat = chevronColumn + gap
}

/// One project of a sidebar tree (a chat project, a code workspace): chevron, badge, name, and trailing what needs
/// attention and the pin. Hover swaps that for "New chat" and the actions menu. The chevron
/// folds the project, the rest of the label opens its home; a dragged chat dropped on the row moves into the
/// project (Chat only). The menu is the kind's own.
struct ProjectTreeRow<MenuItems: View>: View {
    let node: ProjectTreeNode
    let chatCount: Int
    let attention: ProjectAttention
    let isExpanded: Bool
    /// The project's home is on screen.
    var isSelected = false
    /// A chat is being dragged over the row.
    var isDropTarget = false
    /// A quiet word after the name while the project has nothing else to say ("Asleep").
    var quietLabel: String?
    let onOpen: () -> Void
    let onToggle: () -> Void
    let onNewChat: () -> Void
    var moves = ProjectMoveActions.none
    @ViewBuilder let menuItems: () -> MenuItems

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: SidebarMetrics.rowCornerRadius, style: .continuous)
        HStack(spacing: 0) {
            chevronButton
            Button(action: onOpen) { label }
                .buttonStyle(.plain)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(node.name)
                .accessibilityValue(accessibilityValue)
                .accessibilityHint(String(localized: "Open project"))
                .accessibilityAddTraits(isSelected ? .isSelected : [])
            if isHovered { hoverControls }
        }
        .padding(.trailing, isHovered ? 2 : 8)
        .frame(height: ProjectTreeMetrics.rowHeight)
        .background(
            ZStack {
                SidebarRowBackground(
                    cornerRadius: SidebarMetrics.rowCornerRadius,
                    isSelected: isSelected,
                    hoverFill: isDropTarget ? MokunTheme.accent.opacity(MokunOpacity.tint) : (isHovered ? MokunTheme.panelBackground.opacity(MokunOpacity.strong) : Color.clear)
                )
                shape.stroke(isDropTarget ? MokunTheme.accentFill.opacity(MokunOpacity.dimmed) : Color.clear, lineWidth: 1)
            }
        )
        .contentShape(shape)
        .onHover { hovering in withAnimation(MokunMotion.quick) { isHovered = hovering } }
        .mokunContextMenu { menuItems() }
        .accessibilityAction(named: String(localized: "New chat in \(node.name)"), onNewChat)
        .modifier(MoveAccessibility(moves: moves))
    }

    private var chevronButton: some View {
        Button(action: onToggle) {
            Image(systemName: "chevron.right")
                .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                .rotationEffect(.degrees(isExpanded ? 90 : 0))
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
                .frame(width: ProjectTreeMetrics.chevronColumn)
                .padding(.leading, SidebarMetrics.leadA)
                .padding(.trailing, ProjectTreeMetrics.gap)
                .frame(maxHeight: .infinity)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(isExpanded ? String(localized: "Collapse") : String(localized: "Expand"))
        .accessibilityValue(node.name)
    }

    private var label: some View {
        HStack(spacing: ProjectTreeMetrics.gap) {
            ProjectIconBadge(
                iconId: node.iconId,
                colorId: node.colorId,
                size: ProjectTreeMetrics.badgeSize,
                glyphSize: MokunIconSize.tiny
            )
            Text(node.name)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.tail)
                .layoutPriority(1)
            Spacer(minLength: 6)
            if !isHovered { status }
        }
        .frame(maxWidth: .infinity, minHeight: ProjectTreeMetrics.rowHeight, alignment: .leading)
        .contentShape(Rectangle())
    }

    /// What needs you, else a quiet word, then the pin; a running chat or an unseen result shows on its own row.
    /// A chat count is not a status and is not shown.
    @ViewBuilder
    private var status: some View {
        HStack(spacing: 6) {
            if attention.needsYou > 0 {
                MokunPulseDot(tint: MokunTheme.accentFill, size: 6)
                    .help("Needs you")
            } else if let quietLabel {
                Text(quietLabel)
                    .font(MokunType.chrome(MokunType.badge, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
            if node.isPinned { SidebarPinMark() }
        }
        .fixedSize()
    }

    private var hoverControls: some View {
        HStack(spacing: 0) {
            MokunToolbarButton(
                systemImage: "plus",
                help: "New chat in \(node.name)",
                size: MokunControlSize.miniIcon,
                action: onNewChat
            )
            MokunMenuButton(content: { menuItems() }) {
                MokunSymbolImage(name: "ellipsis", pointSize: MokunIconSize.control, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                    .contentShape(Rectangle())
            }
            .help(String(localized: "Project actions"))
            .accessibilityLabel(String(localized: "Project actions"))
        }
    }

    private var accessibilityValue: String {
        var parts = [String(localized: "\(chatCount) chats")]
        if node.isPinned { parts.append(String(localized: "Pinned")) }
        if attention.needsYou > 0 { parts.append(String(localized: "Needs you")) }
        if attention.running > 0 { parts.append(String(localized: "\(attention.running) running")) }
        return parts.joined(separator: ", ")
    }
}

/// VoiceOver's "Move up" and "Move down" for a row that can move.
private struct MoveAccessibility: ViewModifier {
    let moves: ProjectMoveActions

    func body(content: Content) -> some View {
        content.accessibilityActions {
            if let up = moves.up { Button("Move up", action: up) }
            if let down = moves.down { Button("Move down", action: down) }
        }
    }
}

/// A quiet row at the end of a cut-off list: "Show N more". `lead` lines its text up with the rows above.
struct ProjectTreeShowMoreRow: View {
    let title: String
    /// The row's leading padding: `SidebarMetrics.leadA` under the project rows, `leadB` under a project's chats.
    var lead: CGFloat = SidebarMetrics.leadA
    let action: () -> Void
    @State private var isHovered = false

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .padding(.leading, lead)
                .frame(maxWidth: .infinity, minHeight: SidebarMetrics.navRowHeight, alignment: .leading)
                .background(
                    RoundedRectangle(cornerRadius: SidebarMetrics.rowCornerRadius, style: .continuous)
                        .fill(isHovered ? MokunTheme.panelBackground.opacity(MokunOpacity.strong) : .clear)
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
    }
}

/// A section label of a project tree ("Projects", "Chats") with the plus that adds to it (the project list
/// only: a chat without a project starts from the top row) and, when it has section options, a "…" menu. A chat dropped on the label of "Chats" leaves its project.
struct ProjectTreeSectionHeader<MenuContent: View>: View {
    let title: String
    var addHelp: LocalizedStringResource?
    var isDropTarget = false
    @ViewBuilder let menu: () -> MenuContent
    var onAdd: (() -> Void)?
    @State private var isHovered = false

    var body: some View {
        HStack(spacing: 0) {
            Text(verbatim: title)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(isDropTarget ? MokunTheme.accent : MokunTheme.inkMuted)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            controls
                // Shown on hover only; kept in the layout and the accessibility tree so nothing shifts.
                .opacity(isHovered ? 1 : 0)
                .allowsHitTesting(isHovered)
        }
        .padding(.leading, SidebarMetrics.edgeA)
        .padding(.trailing, 8)
        .frame(height: MokunControlSize.miniIcon + 4)
        .background(
            RoundedRectangle(cornerRadius: SidebarMetrics.rowCornerRadius, style: .continuous)
                .fill(isDropTarget ? MokunTheme.accent.opacity(MokunOpacity.tint) : .clear)
        )
        .contentShape(Rectangle())
        .onHover { hovering in withAnimation(MokunMotion.quick) { isHovered = hovering } }
        .padding(.top, SidebarMetrics.sectionGap)
    }

    private var controls: some View {
        HStack(spacing: 0) {
            if let addHelp, let onAdd {
                MokunToolbarButton(systemImage: "plus", help: addHelp, size: MokunControlSize.miniIcon, action: onAdd)
            }
            if MenuContent.self != EmptyView.self {
                MokunMenuButton(content: menu) {
                    MokunSymbolImage(name: "ellipsis", pointSize: MokunIconSize.control, weight: .semibold)
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                        .contentShape(Rectangle())
                }
                .help(String(localized: "Section options"))
                .accessibilityLabel(String(localized: "Section options"))
            }
        }
    }
}

extension ProjectTreeSectionHeader where MenuContent == EmptyView {
    init(title: String, addHelp: LocalizedStringResource, isDropTarget: Bool = false, onAdd: @escaping () -> Void) {
        self.init(title: title, addHelp: addHelp, isDropTarget: isDropTarget, menu: { EmptyView() }, onAdd: onAdd)
    }
}
