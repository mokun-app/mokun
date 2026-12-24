import SwiftUI

/// One compact sidebar row: a 22 pt glyph column, a 14 pt regular ink title (the chat rows below read one tier
/// quieter, in inkSecondary) and an optional trailing accessory;
/// hover fills lightly, the open page fills like a selected chat.
/// New chat, Search, the destination pages and the list-end Archive row all wear it;
/// a quiet row (the Archive footer) sets its title smaller, regular and muted.
struct SidebarNavRow<Leading: View, Trailing: View>: View {
    let title: LocalizedStringKey
    let isActive: Bool
    var isQuiet = false
    let leading: Leading
    let trailing: Trailing
    @State private var isHovered = false

    init(
        title: LocalizedStringKey,
        isActive: Bool = false,
        isQuiet: Bool = false,
        @ViewBuilder leading: () -> Leading,
        @ViewBuilder trailing: () -> Trailing
    ) {
        self.title = title
        self.isActive = isActive
        self.isQuiet = isQuiet
        self.leading = leading()
        self.trailing = trailing()
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: SidebarMetrics.rowCornerRadius, style: .continuous)
        HStack(spacing: SidebarMetrics.navLabelGap) {
            leading
                .foregroundStyle(titleColor)
                .frame(width: SidebarMetrics.iconColumnWidth, height: SidebarMetrics.iconColumnWidth)
            Text(title)
                .font(titleFont)
                .foregroundStyle(titleColor)
                .lineLimit(1)
            Spacer(minLength: 0)
            trailing
        }
        .padding(.horizontal, SidebarMetrics.navRowPadding)
        .frame(height: SidebarMetrics.navRowHeight)
        .background(SidebarRowBackground(
            cornerRadius: SidebarMetrics.rowCornerRadius,
            isSelected: isActive,
            hoverFill: isHovered ? MokunTheme.panelBackground.opacity(MokunOpacity.strong) : .clear
        ))
        .contentShape(shape)
        .onHover { hovering in withAnimation(MokunMotion.quick) { isHovered = hovering } }
    }

    private var titleFont: Font {
        if isQuiet && !isActive { return MokunType.chrome(MokunType.caption) }
        return MokunType.chrome(MokunType.body, weight: isActive ? .semibold : .regular)
    }

    private var titleColor: Color {
        if isActive { return MokunTheme.ink }
        return isQuiet ? MokunTheme.inkMuted : MokunTheme.ink
    }
}

extension EnvironmentValues {
    /// Leading padding of a chat row inside the list (`SidebarMetrics.leadA`, or `leadB` inside a project), so its
    /// title lands on one of the sidebar's two left edges while the row's fill keeps the full width.
    @Entry var sidebarRowLead: CGFloat = SidebarMetrics.navRowPadding
}

/// The one pin form of the sidebar: a quiet trailing glyph on a pinned project or chat. Its row's accessibility
/// value says "Pinned".
struct SidebarPinMark: View {
    var body: some View {
        Image(systemName: "pin.fill")
            .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
            .foregroundStyle(MokunTheme.railInk)
            .accessibilityHidden(true)
    }
}

/// The background every sidebar row shares: the selected row is a small raised card in the
/// centre sheet's tone (fill, hairline, shadow on the shape alone); any other row shows the
/// caller's hover fill.
struct SidebarRowBackground: View {
    let cornerRadius: CGFloat
    let isSelected: Bool
    let hoverFill: Color

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        if isSelected {
            shape.fill(MokunTheme.panelBackground)
                .overlay(shape.strokeBorder(MokunTheme.borderSoft, lineWidth: 1))
                .mokunElevation(.raised)
        } else {
            shape.fill(hoverFill)
        }
    }
}

extension SidebarNavRow where Leading == MokunSymbolImage {
    init(
        title: LocalizedStringKey,
        systemImage: String,
        isActive: Bool = false,
        isQuiet: Bool = false,
        @ViewBuilder trailing: () -> Trailing
    ) {
        self.init(title: title, isActive: isActive, isQuiet: isQuiet, leading: {
            MokunSymbolImage(
                name: systemImage,
                pointSize: isQuiet ? MokunIconSize.title : MokunIconSize.toolbar,
                weight: isActive ? .semibold : .regular
            )
        }, trailing: trailing)
    }
}

/// The one quiet action row an empty or sparse part of the list offers ("New project", "New chat"): a plus on
/// edge A and the label on edge B, or the label alone on `lead`; inkMuted, ink on hover, at the chat rows' height.
struct SidebarQuietActionRow: View {
    let title: String
    var showsPlus = false
    /// The row's leading padding inside the list (`SidebarMetrics.leadA` / `leadB`).
    var lead: CGFloat = SidebarMetrics.leadA
    /// A list with its own icon column and row height (Settings › Providers) passes them.
    var iconWidth: CGFloat = SidebarMetrics.iconColumnWidth
    var iconGap: CGFloat = SidebarMetrics.navLabelGap
    var height: CGFloat = SessionListMetrics.rowHeight
    let action: () -> Void
    @State private var isHovered = false

    var body: some View {
        Button(action: action) {
            HStack(spacing: iconGap) {
                if showsPlus {
                    MokunSymbolImage(name: "plus", pointSize: MokunIconSize.title, weight: .regular)
                        .frame(width: iconWidth, height: iconWidth)
                        .accessibilityHidden(true)
                }
                Text(verbatim: title)
                    .font(MokunType.chrome(MokunType.body))
                    .lineLimit(1)
            }
            .foregroundStyle(isHovered ? MokunTheme.ink : MokunTheme.inkMuted)
            .padding(.leading, lead)
            .padding(.trailing, SidebarMetrics.navRowPadding)
            .frame(maxWidth: .infinity, minHeight: height, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: SidebarMetrics.rowCornerRadius, style: .continuous)
                    .fill(isHovered ? MokunTheme.panelBackground.opacity(MokunOpacity.strong) : .clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering in withAnimation(MokunMotion.quick) { isHovered = hovering } }
    }
}

/// "New chat": a plain plus glyph in the nav-row form. The Design tab's "New design" row is its twin.
struct NewChatRowLabel: View {
    var title: LocalizedStringKey = "New chat"
    /// Width kept free at the trailing edge for a button laid over the row.
    var trailingReserve: CGFloat = 0

    var body: some View {
        SidebarNavRow(title: title) {
            PlusMark()
                .stroke(style: StrokeStyle(lineWidth: 1.5, lineCap: .round))
                .frame(width: 11, height: 11)
                .frame(width: SidebarMetrics.iconColumnWidth, height: SidebarMetrics.iconColumnWidth)
                .accessibilityHidden(true)
        } trailing: {
            Color.clear.frame(width: trailingReserve, height: 1)
        }
    }
}

/// A plus drawn as two strokes through the exact center of its frame, so the
/// badge's glyph never inherits a font's baseline or side bearings.
private struct PlusMark: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.midX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
        path.move(to: CGPoint(x: rect.minX, y: rect.midY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        return path
    }
}

/// "Search": opens the palette over everything.
struct SearchRowButton: View {
    var body: some View {
        Button {
            NotificationCenter.default.post(name: .mokunSearchEverything, object: GlobalSearchScope.all)
        } label: {
            SidebarNavRow(title: "Search", systemImage: "magnifyingglass") { EmptyView() }
        }
        .buttonStyle(.plain)
        .help("Search chats, projects and files")
        .accessibilityLabel("Search")
    }
}

/// The list-end row that opens the Archive page; the number of archived chats trails it.
struct ArchiveRowButton: View {
    let isActive: Bool
    var count = 0
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            SidebarNavRow(title: "archive.title", systemImage: ChatDestination.archive.systemImage, isActive: isActive, isQuiet: true) {
                HStack(spacing: 6) {
                    if count > 0 {
                        Text(count.formatted())
                            .font(MokunType.chrome(MokunType.sectionLabel))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .monospacedDigit()
                    }
                    Image(systemName: "chevron.right")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("archive.title")
        .accessibilityValue(count > 0 ? count.formatted() : "")
        .accessibilityAddTraits(isActive ? .isSelected : [])
    }
}
