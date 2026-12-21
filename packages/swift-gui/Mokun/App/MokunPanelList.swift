import AppKit
import SwiftUI

/// The text ladder of a content panel (inspector, project home, library lists): each rung is a text role, a
/// weight and an ink, and no rung is larger, heavier or darker than the one above it, so a heading always
/// outranks what it heads. `contracts/text-hierarchy.json` holds the ladder; Tauri mirrors it in
/// `hierarchyTiers` (`type-roles.ts`) and `tokens.test.ts` pins both against the contract.
/// The sidebar keeps its own calmer ladder (GUI-Design-Rules S7).
enum MokunTier: String, CaseIterable, Sendable {
    /// The panel's name in its header ("Overview").
    case title
    /// A section that spans rows ("Files").
    case section
    /// One entry of a list: a file, a source, a plan step.
    case row
    /// A label that only sorts the rows of a section ("Created"); it ranks below the rows it sorts.
    case group
    /// A row's second line, a header's count.
    case detail

    private var spec: (role: MokunTextRole, weight: Font.Weight, ink: Color) {
        switch self {
        case .title: (.body, .semibold, MokunTheme.ink)
        case .section: (.label, .semibold, MokunTheme.ink)
        case .row: (.label, .medium, MokunTheme.ink)
        case .group: (.badge, .medium, MokunTheme.inkMuted)
        case .detail: (.badge, .regular, MokunTheme.inkMuted)
        }
    }

    var size: CGFloat { spec.role.size }
    var font: Font { MokunType.chrome(spec.role.size, weight: spec.weight) }
    /// The same size with a lighter weight, for a value beside the rung's text (a header's count).
    func font(weight: Font.Weight) -> Font { MokunType.chrome(spec.role.size, weight: weight) }
    var ink: Color { spec.ink }
}

/// Layout of a content panel's sections: the air above and below a section's hairline and the gap between
/// a section's header and its rows.
enum MokunPanelListMetrics {
    /// @provenance design
    static let sectionPadding: CGFloat = 18
    /// @provenance design
    static let headerHeight: CGFloat = 28
    /// @provenance design
    static let rowMinHeight: CGFloat = 40
}

extension Text {
    /// Text set on a rung of the panel ladder, in that rung's ink.
    func mokunTier(_ tier: MokunTier) -> some View {
        font(tier.font).foregroundStyle(tier.ink)
    }
}

/// A section's header: its title on the `section` rung, the count as a quiet value after it, then an optional
/// accessory (a section's own controls). With `onToggle` it is a disclosure: the chevron trails and pressing the
/// title opens or closes the section.
struct MokunSectionHeader<Accessory: View>: View {
    let title: String
    var count: Int? = nil
    var isOpen = true
    var onToggle: (() -> Void)? = nil
    @ViewBuilder var accessory: () -> Accessory

    var body: some View {
        HStack(spacing: 6) {
            if let onToggle {
                Button(action: onToggle) {
                    HStack(spacing: 6) {
                        label
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right")
                            .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                            .foregroundStyle(MokunTier.detail.ink)
                            .rotationEffect(.degrees(isOpen ? 90 : 0))
                            .accessibilityHidden(true)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
                .accessibilityValue(isOpen ? String(localized: "Expanded") : String(localized: "Collapsed"))
            } else {
                label
                    .accessibilityElement(children: .combine)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
            }
            accessory()
        }
        .frame(minHeight: MokunPanelListMetrics.headerHeight)
    }

    private var label: some View {
        HStack(spacing: 6) {
            Text(title).mokunTier(.section)
            if let count {
                Text(count, format: .number)
                    .font(MokunTier.section.font(weight: .regular))
                    .monospacedDigit()
                    .foregroundStyle(MokunTier.detail.ink)
            }
        }
    }
}

extension MokunSectionHeader where Accessory == EmptyView {
    init(title: String, count: Int? = nil, isOpen: Bool = true, onToggle: (() -> Void)? = nil) {
        self.init(title: title, count: count, isOpen: isOpen, onToggle: onToggle) { EmptyView() }
    }
}

/// A label that sorts a section's rows ("Created", "Uploaded"), on the `group` rung.
struct MokunGroupLabel: View {
    let title: String

    var body: some View {
        Text(title)
            .mokunTier(.group)
            .padding(.top, 8)
            .accessibilityAddTraits(.isHeader)
    }
}

/// The sections of a content panel, flat on the ground: a hairline with the same air above and below it between
/// two sections; the panel's own padding frames the stack. A section the content leaves out (an `if`, an empty
/// builder) takes its hairline with it.
struct MokunPanelStack<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Group(subviews: content()) { sections in
                ForEach(sections) { section in
                    if section.id != sections.first?.id {
                        MokunDivider(strength: .hairline)
                            .padding(.vertical, MokunPanelListMetrics.sectionPadding)
                    }
                    section
                }
            }
        }
    }
}

/// One section of a `MokunPanelStack`: its header over its rows, with the panel's gap between them.
struct MokunPanelSection<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 6) { content() }
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// One entry of a panel list: a neutral tile, the title on the `row` rung over an optional `detail` line,
/// and an optional trailing tag. The whole row is the button; hover fills it.
struct MokunListRow<Trailing: View>: View {
    let tile: MokunIconTile
    let title: String
    var detail: String? = nil
    var titleTruncation: Text.TruncationMode = .middle
    let action: () -> Void
    @ViewBuilder var trailing: () -> Trailing

    @State private var isHovering = false

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                tile
                VStack(alignment: .leading, spacing: 1) {
                    Text(title)
                        .mokunTier(.row)
                        .lineLimit(1)
                        .truncationMode(titleTruncation)
                    if let detail {
                        Text(verbatim: detail)
                            .mokunTier(.detail)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 4)
                trailing()
            }
            .padding(.horizontal, 8)
            .frame(minHeight: MokunPanelListMetrics.rowMinHeight)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(isHovering ? MokunTheme.ink.opacity(MokunOpacity.hoverFill) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.horizontal, -8)
        .onHover { hovering in withAnimation(MokunMotion.quick) { isHovering = hovering } }
    }
}

extension MokunListRow where Trailing == EmptyView {
    init(
        tile: MokunIconTile,
        title: String,
        detail: String? = nil,
        titleTruncation: Text.TruncationMode = .middle,
        action: @escaping () -> Void
    ) {
        self.init(tile: tile, title: title, detail: detail, titleTruncation: titleTruncation, action: action) {
            EmptyView()
        }
    }
}

extension MokunIconTile {
    /// The neutral tile of a panel list row.
    static func listRow(systemImage: String) -> MokunIconTile {
        MokunIconTile(systemImage: systemImage, size: MokunTileSize.md, tint: MokunTheme.inkSecondary)
    }

    /// The neutral tile with a letter (a source's domain).
    static func listRow(letter: String) -> MokunIconTile {
        MokunIconTile(letter: letter, size: MokunTileSize.md, tint: MokunTheme.inkSecondary)
    }

    /// The neutral tile with a site's icon (a source's favicon).
    static func listRow(image: NSImage) -> MokunIconTile {
        MokunIconTile(image: image, size: MokunTileSize.md, tint: MokunTheme.inkSecondary)
    }
}
