import SwiftUI

/// "Color · from this page" of the edit view: the page's color tokens as swatches, "Custom…"
/// for any other color, and where a change lands — only on this element, or on the token itself
/// (everywhere it is used; possible while the shown color is a token). An element with text
/// switches between its text and its background color.
/// Mirrors Tauri `DesignEditPanel.tsx`.
struct DesignEditColorSection: View {
    let store: DesignEditStore
    let kind: DesignElementKind
    /// False where a section title already names it.
    var showsTitle = true

    private enum Part: Hashable { case text, background }
    private enum Scope: Hashable { case here, everywhere }

    @State private var part: Part = .text
    @State private var scope: Scope = .here
    @State private var showsAllSwatches = false
    @State private var swatchAreaWidth: CGFloat = 0

    /// A swatch's circle and its selection ring.
    static let swatchCell: CGFloat = MokunControlSize.miniIcon - 2
    static let swatchSpacing: CGFloat = 6
    /// Rows of swatches before the rest folds behind "+N".
    static let collapsedRows = 2

    /// How many swatch cells fit a row of `width`.
    static func perRow(width: CGFloat, cell: CGFloat = swatchCell) -> Int {
        max(1, Int((width + swatchSpacing) / (cell + swatchSpacing)))
    }

    private var property: String { kind == .text && part == .text ? "color" : "background-color" }
    private var swatches: [DesignToken] { DesignColorChoice.swatches(store.tokens) }
    private var token: DesignToken? { DesignColorChoice.token(of: store.styleValue(property), in: store.tokens) }
    private var effectiveScope: Scope { token == nil ? .here : scope }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if showsTitle {
                MokunSectionHeader(
                    title: swatches.isEmpty ? String(localized: "Color") : String(localized: "Color · from this page")
                )
            }
            if kind == .text {
                MokunSegmentedControl(
                    segments: [
                        .init(value: Part.text, title: "Text", help: "Change the text color"),
                        .init(value: Part.background, title: "Background", help: "Change the background color")
                    ],
                    selection: part,
                    fillsWidth: true,
                    accessibilityLabel: "Which color"
                ) { part = $0 }
            }
            swatchRow
            if !swatches.isEmpty { scopeControl }
        }
        .onChange(of: property) { _, _ in scope = .here }
    }

    /// The swatches in rows as wide as the card; past `collapsedRows` the last cell shows how many more there
    /// are and opens the rest.
    private var swatchRow: some View {
        let shown = token
        let perRow = Self.perRow(width: swatchAreaWidth)
        let count = DesignColorChoice.shown(
            total: swatches.count, perRow: perRow, rows: Self.collapsedRows, expanded: showsAllSwatches)
        let folds = swatches.count > perRow * Self.collapsedRows
        let visible = Array(swatches.prefix(count))
        return VStack(alignment: .leading, spacing: 8) {
            LazyVGrid(
                columns: Array(repeating: GridItem(.fixed(Self.swatchCell), spacing: Self.swatchSpacing), count: perRow),
                alignment: .leading,
                spacing: Self.swatchSpacing
            ) {
                ForEach(visible) { swatch in
                    Button { choose(swatch) } label: { swatchFace(swatch, isSelected: swatch.name == shown?.name) }
                        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.badge))
                        .help(DesignEditChanges.tokenTitle(swatch.name))
                        .accessibilityLabel(DesignEditChanges.tokenTitle(swatch.name))
                        .accessibilityAddTraits(swatch.name == shown?.name ? .isSelected : [])
                }
                if folds {
                    DesignSwatchFoldCell(
                        hidden: swatches.count - visible.count, total: swatches.count, isExpanded: showsAllSwatches
                    ) { showsAllSwatches.toggle() }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { swatchAreaWidth = $0 }
            ColorPicker("Custom…", selection: Binding(get: { shownColor }, set: { custom($0) }), supportsOpacity: false)
                .font(MokunType.chrome(MokunType.caption))
        }
    }

    private func swatchFace(_ swatch: DesignToken, isSelected: Bool) -> some View {
        Circle()
            .fill(DesignCSSColor.color(store.tokenValue(swatch)) ?? .clear)
            .frame(width: MokunControlSize.miniIcon - 6, height: MokunControlSize.miniIcon - 6)
            .overlay(Circle().strokeBorder(MokunTheme.borderSoft, lineWidth: 1))
            .padding(2)
            .overlay(Circle().strokeBorder(isSelected ? MokunTheme.accentFill : .clear, lineWidth: 2))
    }

    private var scopeControl: some View {
        VStack(alignment: .leading, spacing: 4) {
            MokunSegmentedControl(
                segments: [
                    .init(value: Scope.here, title: "Only here", help: "Change only this element"),
                    .init(value: Scope.everywhere, title: "Everywhere", help: "Change the page's color itself")
                ],
                selection: effectiveScope,
                fillsWidth: true,
                accessibilityLabel: "Where the color applies"
            ) { scope = $0 }
            .disabled(token == nil)
            if effectiveScope == .everywhere, let token {
                Text("Changes “\(DesignEditChanges.tokenTitle(token.name))” on every element that uses it")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    /// What the picker shows: the shown color, a token read through its (drafted) value.
    private var shownColor: Color {
        let current = store.styleValue(property)
        let resolved = DesignColorChoice.token(of: current, in: store.tokens).map { store.tokenValue($0) } ?? current
        return DesignCSSColor.color(resolved) ?? .clear
    }

    /// A swatch sets this element's color to the token, so it keeps following it.
    private func choose(_ swatch: DesignToken) {
        scope = .here
        store.setStyle(property, DesignColorChoice.reference(swatch))
    }

    private func custom(_ color: Color) {
        let hex = DesignCSSColor.hex(color)
        guard effectiveScope == .everywhere, let token else {
            store.setStyle(property, hex)
            return
        }
        // The element follows the token again: its own literal would hide the new value.
        if let own = store.draftStyle[property], !own.hasPrefix("var(") { store.revertStyle(property) }
        store.setToken(token.name, hex)
    }
}

/// The last cell of folded swatch rows: "+12", a chevron to fold the rows again once all are shown.
struct DesignSwatchFoldCell: View {
    let hidden: Int
    let total: Int
    let isExpanded: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Group {
                if isExpanded {
                    MokunSymbolImage(name: "chevron.up", pointSize: MokunIconSize.chevron, weight: .semibold)
                } else {
                    Text(verbatim: "+\(hidden)")
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .monospacedDigit()
                        .minimumScaleFactor(0.7)
                }
            }
            .foregroundStyle(MokunTheme.inkSecondary)
            .frame(width: DesignEditColorSection.swatchCell, height: DesignEditColorSection.swatchCell)
            .background(Circle().fill(MokunTheme.panelMuted))
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.badge))
        .help(isExpanded ? String(localized: "Show fewer colors") : String(localized: "Show all \(total) colors"))
    }
}
