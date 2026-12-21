import SwiftUI

extension LocalizedStringResource {
    /// Dynamic text (a file name, a model's answer, an already-localized
    /// string) for a component whose parameter is a `LocalizedStringResource`:
    /// shown as given, never looked up.
    static func verbatim(_ text: String) -> LocalizedStringResource { "\(text)" }
}

// Shared chrome controls — the refined language of the inspector card, used by
// every panel header and toolbar (canvas, editor, terminal, inspector tabs,
// find bar …). Tauri mirrors them in `apps/tauri-gui/src/ui/primitives/`
// (`ToolbarButton`, `SegmentedControl`, `IconTile`, `EmptyState`).

/// Heading tile: accent glyph on a 12 % accent rounded square (inspector
/// single-tab heading, canvas header, empty chat).
struct MokunIconTile: View {
    private let mark: Mark
    var size: CGFloat = 30
    var tint: Color = MokunTheme.accent

    private enum Mark { case symbol(String), letter(String) }

    init(systemImage: String, size: CGFloat = 30, tint: Color = MokunTheme.accent) {
        mark = .symbol(systemImage)
        self.size = size
        self.tint = tint
    }

    /// A letter in place of the glyph (a source's domain).
    init(letter: String, size: CGFloat = 30, tint: Color = MokunTheme.accent) {
        mark = .letter(letter)
        self.size = size
        self.tint = tint
    }

    var body: some View {
        Group {
            switch mark {
            case .symbol(let name):
                MokunSymbolImage(name: name, pointSize: MokunIconSize.control, weight: .semibold)
            case .letter(let letter):
                Text(verbatim: letter).font(MokunType.chrome(MokunType.caption, weight: .semibold))
            }
        }
        .foregroundStyle(tint)
        .frame(width: size, height: size)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                .fill(tint.opacity(MokunOpacity.tint))
        )
    }
}

/// Borderless toolbar button (`MokunIconButtonStyle`): hover fill, accent
/// tint while `isActive`, help text doubling as the accessibility label.
struct MokunToolbarButton: View {
    let systemImage: String
    let help: LocalizedStringResource
    var isActive = false
    var size: CGFloat = MokunControlSize.toolbarButton
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.control, weight: .semibold)
        }
        .buttonStyle(MokunIconButtonStyle(size: size, isActive: isActive))
        .help(help)
        .accessibilityLabel(help)
        .accessibilityAddTraits(isActive ? .isSelected : [])
    }
}

/// `⋯` menu with the toolbar-button look.
struct MokunToolbarMenu<Content: View>: View {
    var systemImage = "ellipsis"
    let help: LocalizedStringResource
    @ViewBuilder let content: () -> Content

    @State private var isHovered = false

    var body: some View {
        MokunMenuButton(content: content) {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.control, weight: .semibold)
                .foregroundStyle(MokunTheme.inkSecondary)
                .frame(width: MokunControlSize.toolbarButton, height: MokunControlSize.toolbarButton)
                .background(
                    RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                        .fill(isHovered ? MokunTheme.panelMuted.opacity(MokunButtonSpec.Toolbar.hover) : .clear)
                )
                .contentShape(Rectangle())
        }
        .fixedSize()
        .onHover { isHovered = $0 }
        .help(help)
        .accessibilityLabel(help)
    }
}

/// A labelled toolbar verb — icon and word, Claude Design's "Comment · Edit ·
/// Present": hover fill, accent while `isActive`, keyboard focusable with a
/// visible ring. `showsTitle: false` is its compact form (the word moves to
/// the tooltip and the accessibility label).
struct MokunToolbarLabelButton: View {
    let title: LocalizedStringResource
    let systemImage: String
    var help: LocalizedStringResource?
    var isActive = false
    var showsTitle = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            MokunToolbarLabel(title: showsTitle ? title : nil, systemImage: systemImage)
        }
        .buttonStyle(MokunToolbarLabelStyle(isActive: isActive))
        .help(help ?? title)
        .accessibilityLabel(title)
        .accessibilityHint(help.map { Text($0) } ?? Text(verbatim: ""))
        .accessibilityAddTraits(isActive ? .isSelected : [])
    }
}

/// A labelled toolbar menu ("Variant ▾", "Fit ▾", "Present ▾"): the label's
/// look with a small chevron; `primaryAction` makes a click run it and the
/// chevron open the menu.
struct MokunToolbarLabelMenu<Content: View>: View {
    let title: LocalizedStringResource
    var systemImage: String?
    var help: LocalizedStringResource?
    var showsTitle = true
    var maxTitleWidth: CGFloat? = nil
    var primaryAction: (() -> Void)? = nil
    /// The primary action's mode is on (same tint as an active label button).
    var isActive = false
    @ViewBuilder let content: () -> Content

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
        let titleLabel = MokunToolbarLabel(title: showsTitle ? title : nil, systemImage: systemImage, maxTitleWidth: maxTitleWidth)
            .foregroundStyle(isActive ? MokunTheme.accent : MokunTheme.inkSecondary)
        let chevron = MokunSymbolImage(name: "chevron.down", pointSize: MokunIconSize.tiny, weight: .bold)
            .foregroundStyle(MokunTheme.inkMuted)
        Group {
            if let primaryAction {
                // Split control: the word runs the primary action, the chevron opens the menu.
                HStack(spacing: 2) {
                    Button(action: primaryAction) { titleLabel }
                        .buttonStyle(.plain)
                    MokunMenuButton(content: content) { chevron.frame(width: 16, height: MokunControlSize.toolbarButton) }
                }
            } else {
                MokunMenuButton(content: content) {
                    HStack(spacing: 4) { titleLabel; chevron }
                }
            }
        }
        .padding(.horizontal, MokunButtonSpec.Toolbar.labelledPaddingX)
        .frame(minHeight: MokunButtonSpec.Toolbar.size)
        .background(shape.fill(isActive ? MokunTheme.accent.opacity(MokunButtonSpec.Toolbar.active) : (isHovered ? MokunTheme.panelMuted.opacity(MokunButtonSpec.Toolbar.hover) : .clear)))
        .contentShape(shape)
        .fixedSize()
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
        .help(help ?? title)
        .accessibilityLabel(title)
    }
}

/// Icon + word (the shared face of the two controls above; the caller tints it).
struct MokunToolbarLabel: View {
    let title: LocalizedStringResource?
    let systemImage: String?
    var maxTitleWidth: CGFloat? = nil

    var body: some View {
        HStack(spacing: MokunButtonSpec.Toolbar.gap) {
            if let systemImage {
                MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.control, weight: .semibold)
            }
            if let title {
                Text(title)
                    .font(MokunType.chrome(MokunType.label, weight: .medium))
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(maxWidth: maxTitleWidth, alignment: .leading)
            }
        }
    }
}

struct MokunToolbarLabelStyle: ButtonStyle {
    var isActive = false

    func makeBody(configuration: Configuration) -> some View {
        MokunToolbarLabelBody(label: configuration.label, isPressed: configuration.isPressed, isActive: isActive)
    }
}

private struct MokunToolbarLabelBody<Label: View>: View {
    let label: Label
    let isPressed: Bool
    let isActive: Bool

    @Environment(\.isEnabled) private var isEnabled
    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
        label
            .foregroundStyle(isActive ? MokunTheme.accent : MokunTheme.inkSecondary)
            .padding(.horizontal, MokunButtonSpec.Toolbar.labelledPaddingX)
            .frame(minWidth: MokunButtonSpec.Toolbar.size, minHeight: MokunButtonSpec.Toolbar.size)
            .background(shape.fill(fill))
            .overlay(MokunFocusRing(shape: shape))
            .contentShape(shape)
            .opacity(isEnabled ? 1 : MokunButtonSpec.Toolbar.disabled)
            .onHover { isHovered = $0 && isEnabled }
            .animation(MokunMotion.quick, value: isHovered)
            .focusEffectDisabled()
            .mokunPressScale(isPressed)
    }

    private var fill: Color {
        if isActive { return MokunTheme.accent.opacity(isPressed ? MokunButtonSpec.Toolbar.activePressed : MokunButtonSpec.Toolbar.active) }
        if isPressed { return MokunTheme.panelMuted.opacity(MokunButtonSpec.Toolbar.pressed) }
        return isHovered ? MokunTheme.panelMuted.opacity(MokunButtonSpec.Toolbar.hover) : .clear
    }
}

struct MokunToolbarSeparator: View {
    var body: some View {
        Rectangle()
            .fill(MokunTheme.borderSoft.opacity(MokunButtonSpec.Toolbar.separator))
            .frame(width: 1, height: 16)
            .padding(.horizontal, 4)
    }
}

/// One tab of a strip (terminal tabs, browser tabs): leading glyph, title,
/// close button on hover or while active; the active tab is raised on the
/// muted fill with a soft stroke.
struct MokunTabPill<Leading: View>: View {
    let title: String
    let isActive: Bool
    var monospaced = false
    var maxTitleWidth: CGFloat? = nil
    var help: String? = nil
    /// A small accent chip after the title (the agent's tab).
    var badge: LocalizedStringResource? = nil
    let onSelect: () -> Void
    let onClose: () -> Void
    @ViewBuilder let leading: () -> Leading

    private enum FocusPart { case select, close }

    @State private var isHovered = false
    @FocusState private var focusedPart: FocusPart?

    /// The close button shows for the pointer, the active tab and the keyboard.
    private var showsClose: Bool { isHovered || isActive || focusedPart != nil }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
        HStack(spacing: 6) {
            Button(action: onSelect) {
                HStack(spacing: 6) {
                    leading()
                    Text(title)
                        .font(monospaced
                            ? MokunType.mono(MokunType.monoCaption, weight: isActive ? .semibold : .medium)
                            : MokunType.chrome(MokunType.caption, weight: isActive ? .semibold : .medium))
                        .foregroundStyle(isActive ? MokunTheme.ink : MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.tail)
                        .frame(maxWidth: maxTitleWidth, alignment: .leading)
                    if let badge {
                        MokunChip(tone: .accent, size: .compact) { Text(badge) }
                    }
                }
                .padding(.leading, 10)
                .padding(.trailing, showsClose ? 0 : 10)
                .frame(maxHeight: .infinity)
                .contentShape(Rectangle())
            }
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.toolbarButton))
            .focused($focusedPart, equals: .select)
            .help(help ?? title)
            .accessibilityAddTraits(isActive ? .isSelected : [])
            if showsClose {
                Button(action: onClose) {
                    Image(systemName: "xmark")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .frame(width: 14, height: 14)
                        .background(Circle().fill(MokunTheme.panelMuted.opacity(isHovered ? MokunOpacity.nearSolid : MokunOpacity.dimmed)))
                        .accessibilityHidden(true)
                }
                .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.toolbarButton))
                .focused($focusedPart, equals: .close)
                .help("Close \(title)")
                .accessibilityLabel("Close \(title)")
                .padding(.trailing, 10)
                .transition(.opacity.combined(with: .scale(scale: 0.6)))
            }
        }
        .frame(height: 28)
        .background {
            shape
                .fill(isActive
                    ? MokunTheme.panelMuted.opacity(MokunOpacity.strong)
                    : (isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.dimmed) : Color.clear))
                .overlay(shape.stroke(isActive ? MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid) : Color.clear, lineWidth: 1))
        }
        .contentShape(shape)
        .animation(MokunMotion.quick, value: isHovered)
        .animation(MokunMotion.quick, value: isActive)
        .onHover { isHovered = $0 }
        .accessibilityAction(named: Text("Close \(title)"), onClose)
    }
}

/// Inspector tab-cluster look: muted rounded track, the selected segment
/// raised on the panel fill with an ink glyph (or label). `.toolbar` sits in
/// panel headers; `.settings` is a track of `SettingsControlMetrics.height` —
/// the height of the settings text fields and menus beside it. By default the control
/// hugs its labels; `fillsWidth` instead spans the offered width, the segments
/// sharing it in proportion to their labels (a long translation takes more
/// of it, none is clipped).
struct MokunSegmentedControl<Value: Hashable>: View {
    struct Segment: Identifiable {
        let value: Value
        var systemImage: String? = nil
        /// Phosphor id from runtime data (e.g. Design tab output types).
        var phosphorIcon: String? = nil
        var title: LocalizedStringResource? = nil
        let help: LocalizedStringResource
        /// A title that may run long (a folder name) ends in an ellipsis past this width.
        var maxTitleWidth: CGFloat? = nil
        var id: Value { value }
        /// The visible title when there is one; the tooltip names icon-only segments.
        var accessibilityTitle: LocalizedStringResource { title ?? help }
        /// The help when it says more than the visible title; a tooltip equal to an untruncated label beside it is none.
        var tooltip: String {
            let text = String(localized: help)
            guard let title, maxTitleWidth == nil, String(localized: title) == text else { return text }
            return ""
        }
    }

    enum Scale {
        case toolbar
        case settings
        /// A 28 pt switch that sits inside a chip or a row.
        case inline
    }

    let segments: [Segment]
    let selection: Value
    var scale: Scale = .toolbar
    var fillsWidth = false
    var accessibilityLabel: LocalizedStringResource? = nil
    let onSelect: (Value) -> Void

    var body: some View {
        let row = fillsWidth ? AnyLayout(MokunProportionalRowLayout(spacing: 4)) : AnyLayout(HStackLayout(spacing: 4))
        row {
            ForEach(segments) { segment in
                segmentButton(segment)
            }
        }
        .padding(trackInset)
        .background(
            MokunTheme.panelMuted.opacity(MokunOpacity.dimmed),
            in: RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed), lineWidth: 1)
        )
        .fixedSize(horizontal: !fillsWidth, vertical: true)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(accessibilityLabel.map { Text($0) } ?? Text(verbatim: ""))
    }

    private var textSize: CGFloat {
        switch scale {
        case .toolbar: return MokunType.label
        case .settings: return MokunType.body
        case .inline: return MokunType.caption
        }
    }
    private var minWidth: CGFloat { scale == .settings ? 56 : scale == .inline ? 0 : MokunControlSize.segment }
    private var trackInset: CGFloat {
        switch scale {
        case .toolbar: return 4
        case .settings: return 3
        case .inline: return 2
        }
    }
    private var minHeight: CGFloat {
        switch scale {
        case .toolbar: return MokunControlSize.segment
        case .settings: return SettingsControlMetrics.height - trackInset * 2
        case .inline: return MokunControlSize.miniIcon
        }
    }
    /// A filling control hands the slack back to the labels: the width it is
    /// offered is the budget, not the padding around the text.
    private var labelInset: CGFloat { fillsWidth || scale == .inline ? 8 : (scale == .settings ? 16 : 14) }

    private func segmentButton(_ segment: Segment) -> some View {
        let isSelected = segment.value == selection
        let shape = RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
        return Button {
            onSelect(segment.value)
        } label: {
            HStack(spacing: 8) {
                if let systemImage = segment.systemImage {
                    MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.control, weight: .semibold)
                } else if let phosphorIcon = segment.phosphorIcon {
                    PhosphorGlyph(scalar: PhosphorIcons.resolve(phosphorIcon).scalar, size: MokunIconSize.control)
                }
                if let title = segment.title {
                    Text(title)
                        .font(MokunType.chrome(textSize, weight: .semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(fillsWidth ? 0.8 : 1)
                        .frame(maxWidth: segment.maxTitleWidth)
                }
            }
            .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkMuted)
            .padding(.horizontal, segment.title == nil ? 0 : labelInset)
            .frame(minWidth: minWidth, maxWidth: fillsWidth ? .infinity : nil, minHeight: minHeight)
            .background {
                shape
                    .fill(isSelected ? MokunTheme.panelBackground : Color.clear)
                    .overlay(shape.stroke(isSelected ? MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid) : Color.clear, lineWidth: 1))
                    .shadow(color: isSelected ? MokunTheme.shadowInk.opacity(0.06) : .clear, radius: 2, y: 1)
            }
            .contentShape(shape)
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
        .animation(MokunMotion.standard, value: isSelected)
        .help(segment.tooltip)
        .accessibilityLabel(segment.accessibilityTitle)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

/// A row filling the proposed width, each child getting a share proportional
/// to its ideal width (a plain `HStack` would split the width equally).
private struct MokunProportionalRowLayout: Layout {
    var spacing: CGFloat

    private func idealWidths(_ subviews: Subviews) -> [CGFloat] {
        subviews.map { $0.sizeThatFits(.unspecified).width }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let ideals = idealWidths(subviews)
        let gaps = spacing * CGFloat(max(subviews.count - 1, 0))
        let height = subviews.map { $0.sizeThatFits(.unspecified).height }.max() ?? 0
        return CGSize(width: proposal.width ?? ideals.reduce(0, +) + gaps, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let ideals = idealWidths(subviews)
        let total = ideals.reduce(0, +)
        guard total > 0 else { return }
        let available = bounds.width - spacing * CGFloat(max(subviews.count - 1, 0))
        var x = bounds.minX
        for (subview, ideal) in zip(subviews, ideals) {
            let width = available * ideal / total
            subview.place(at: CGPoint(x: x, y: bounds.minY), anchor: .topLeading, proposal: ProposedViewSize(width: width, height: bounds.height))
            x += width + spacing
        }
    }
}

/// The one empty / error state. `.panel` sits inside a card or column
/// (inspector tabs, canvas, editor); `.page` fills a whole surface with a
/// framed hero card (settings pages, the session list).
struct MokunEmptyState: View {
    enum Scale {
        case page
        case panel
        case compact
    }

    let title: LocalizedStringResource
    let message: LocalizedStringResource?
    let systemImage: String
    var scale: Scale = .page
    /// Optional buttons under the message, inside the state (not after a
    /// page-scale state, which fills its container).
    var actions: AnyView?

    init(title: LocalizedStringResource, message: LocalizedStringResource? = nil, systemImage: String, scale: Scale = .page) {
        self.title = title
        self.message = message
        self.systemImage = systemImage
        self.scale = scale
    }

    init<Actions: View>(
        title: LocalizedStringResource,
        message: LocalizedStringResource,
        systemImage: String,
        scale: Scale = .page,
        @ViewBuilder actions: () -> Actions
    ) {
        self.init(title: title, message: message, systemImage: systemImage, scale: scale)
        self.actions = AnyView(actions())
    }

    /// One muted line (a filtered list with no match, a picker with nothing in it); the caller places it.
    init(compact text: LocalizedStringResource) {
        self.init(title: text, message: text, systemImage: "", scale: .compact)
    }

    /// Panel scale, in the order panel call sites read best.
    init(systemImage: String, title: LocalizedStringResource, text: LocalizedStringResource) {
        self.init(title: title, message: text, systemImage: systemImage, scale: .panel)
    }

    var body: some View {
        switch scale {
        case .panel: panel
        case .compact: compact
        case .page: page
        }
    }

    private var compact: some View {
        Text(title)
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkMuted)
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var panel: some View {
        VStack(spacing: 8) {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.prominent, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
            Text(title)
                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
            if let message {
                Text(message)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let actions {
                actions.padding(.top, 4)
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity)
    }

    private var page: some View {
        let card = RoundedRectangle(cornerRadius: MokunRadius.emptyCard, style: .continuous)
        let tile = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return VStack(spacing: 12) {
            Image(systemName: systemImage)
                .font(MokunType.glyph(MokunIconSize.hero, weight: .semibold))
                .foregroundStyle(MokunTheme.accent)
                .frame(width: 48, height: 48)
                .background(MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid), in: tile)
                .overlay(tile.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
                .accessibilityHidden(true)

            VStack(spacing: 4) {
                Text(title)
                    .mokunText(.panelTitle)
                    .foregroundStyle(MokunTheme.ink)
                if let message {
                    Text(message)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .multilineTextAlignment(.center)
                        .lineLimit(3)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if let actions {
                actions.padding(.top, 4)
            }
        }
        .padding(24)
        .frame(maxWidth: 420)
        .background(MokunTheme.panelBackground, in: card)
        .overlay(card.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

extension View {
    /// Sets the font, leading and tracking of a text role.
    func mokunText(_ role: MokunTextRole) -> some View {
        font(role.font).lineSpacing(role.lineSpacing).tracking(role.tracking)
    }
}

extension View {
    /// The eyebrow: the small uppercase caption above a group of rows. The one
    /// owner of uppercase and letter spacing; Tauri twin `Eyebrow`.
    func mokunSectionLabel() -> some View {
        font(MokunType.chrome(MokunType.sectionLabel, weight: .semibold))
            .foregroundStyle(MokunTheme.inkMuted)
            .textCase(.uppercase)
            .kerning(MokunLabelSpec.eyebrowKerning)
    }

    /// The title of a page section: sentence case, 15 semibold, ink. Tauri twin `SectionTitle`.
    func mokunSectionTitle() -> some View {
        font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
            .foregroundStyle(MokunTheme.ink)
            .accessibilityAddTraits(.isHeader)
    }
}
