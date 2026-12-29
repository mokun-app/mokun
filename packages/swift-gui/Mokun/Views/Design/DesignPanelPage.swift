import SwiftUI

/// The Change tab with nothing picked: the page. Its own controls, its colors as swatches with the full token
/// list behind a disclosure, then the design system as one row.
/// Mirrors Tauri `DesignPanelPage.tsx`.
struct DesignPanelPage: View {
    let project: ChatProject
    let projects: ChatProjectStore

    @Environment(DesignTabStore.self) private var store
    @State private var showsAllTokens = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                heading
                MokunPanelStack {
                    if store.shownPage != nil { pageSections }
                    DesignPanelSystemRow(project: project, projects: projects)
                }
                .background { if readsTokens { Color.clear.modifier(tokenReading) } }
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollIndicators(.hidden)
    }

    /// The page's tokens are read while its sections show and no run holds the page.
    private var readsTokens: Bool { store.shownPage != nil && store.actionLock() == nil }

    private var tokenReading: DesignPageTokenReading {
        DesignPageTokenReading(store: store.edits, written: store.shownPage?.modifiedAt)
    }

    private var heading: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Page")
                .mokunTier(.title)
                .accessibilityAddTraits(.isHeader)
            if let label = store.shownPage?.label {
                Text("\(label) · applies to the whole page")
                    .mokunTier(.detail)
                    .lineLimit(2)
            }
        }
    }

    @ViewBuilder
    private var pageSections: some View {
        let edits = store.edits
        if let lock = store.actionLock() {
            MokunPanelSection {
                Text(lock)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        } else {
            if store.select.pageMode == .edit {
                MokunPanelSection {
                    Text("Click something on the page to change just that. A double-click edits text.")
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                        .designTipCard()
                }
            }
            if edits.isLoadingTokens && edits.tokens.isEmpty && edits.tweaks.isEmpty {
                MokunSpinner()
                    .frame(maxWidth: .infinity, minHeight: MokunControlSize.row)
                    .accessibilityLabel("Reading the page's colors and sizes")
            } else if edits.pageTokenCount == 0 {
                MokunEmptyState(compact: "This page has no colors or sizes to adjust")
            } else {
                controls(edits)
                look(edits)
            }
        }
    }

    @ViewBuilder
    private func controls(_ edits: DesignEditStore) -> some View {
        if !edits.tweaks.isEmpty {
            MokunPanelSection {
                MokunSectionHeader(title: MokunAction.designControls.text())
                ForEach(edits.tweaks) { tweak in DesignTweakRow(tweak: tweak, store: edits) }
            }
        }
    }

    @ViewBuilder
    private func look(_ edits: DesignEditStore) -> some View {
        if !edits.tokens.isEmpty {
            Text("Whole page style")
                .mokunTier(.title)
                .accessibilityAddTraits(.isHeader)
        }
        if !DesignColorChoice.swatches(edits.tokens).isEmpty {
            MokunPanelSection {
                MokunSectionHeader(title: String(localized: "Look"))
                DesignPanelSwatches(store: edits)
            }
        }
        if !edits.tokens.isEmpty {
            MokunPanelSection {
                MokunSectionHeader(
                    title: String(localized: "All colors and sizes"),
                    count: edits.tokens.count,
                    isOpen: showsAllTokens,
                    onToggle: { withAnimation(MokunMotion.standard) { showsAllTokens.toggle() } }
                )
                if showsAllTokens { DesignPageTokensSection(store: edits) }
            }
        }
    }
}

/// The page's color tokens as a row of swatches, each opening the color picker for its token; past two rows
/// the last cell says how many more there are.
struct DesignPanelSwatches: View {
    let store: DesignEditStore

    @State private var width: CGFloat = 0
    @State private var showsAll = false

    /// The system color well's width.
    private static let cell: CGFloat = 40

    var body: some View {
        let swatches = DesignColorChoice.swatches(store.tokens)
        let perRow = DesignEditColorSection.perRow(width: width, cell: Self.cell)
        let rows = DesignEditColorSection.collapsedRows
        let shown = DesignColorChoice.shown(total: swatches.count, perRow: perRow, rows: rows, expanded: showsAll)
        LazyVGrid(
            columns: Array(repeating: GridItem(.fixed(Self.cell), spacing: DesignEditColorSection.swatchSpacing), count: perRow),
            alignment: .leading,
            spacing: DesignEditColorSection.swatchSpacing
        ) {
            ForEach(swatches.prefix(shown)) { token in
                ColorPicker(token.name, selection: Binding(
                    get: { DesignCSSColor.color(store.tokenValue(token)) ?? .clear },
                    set: { store.setToken(token.name, DesignCSSColor.hex($0)) }
                ), supportsOpacity: false)
                .labelsHidden()
                .help(DesignEditChanges.tokenTitle(token.name))
            }
            if swatches.count > perRow * rows {
                DesignSwatchFoldCell(hidden: swatches.count - shown, total: swatches.count, isExpanded: showsAll) {
                    showsAll.toggle()
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }
}

/// "Design system": the system the design follows as one row — specimen, name and "Change…", which opens the
/// switcher in a popover.
struct DesignPanelSystemRow: View {
    let project: ChatProject
    let projects: ChatProjectStore

    @Environment(DesignTabStore.self) private var store
    @State private var isPicking = false

    /// The specimen thumbnail's width; its height follows the specimen's 16:10.
    private static let thumbnailWidth: CGFloat = 48

    var body: some View {
        let system = DesignSystemSwitchPanel.current(in: store.pack, project.design)
        // A library system removed since keeps its copy in the project, named by its title.
        let title = system?.title ?? project.design?.importedDesignSystem ?? String(localized: "None")
        MokunPanelSection {
            MokunSectionHeader(title: String(localized: "Design system"))
            HStack(spacing: 10) {
                thumbnail(system)
                    .frame(width: Self.thumbnailWidth)
                    .clipShape(RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
                            .strokeBorder(MokunTheme.borderSoft, lineWidth: 1)
                    )
                Text(verbatim: title)
                    .mokunTier(.row)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button("Change…") { isPicking.toggle() }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    .popover(isPresented: $isPicking, arrowEdge: .bottom) {
                        DesignSystemSwitchPanel(project: project, projects: projects, showsTemplates: false) {
                            isPicking = false
                        }
                        .environment(store)
                    }
            }
        }
        .task { if store.pack.isEmpty { await store.loadPack() } }
    }

    @ViewBuilder
    private func thumbnail(_ system: DesignSystemEntry?) -> some View {
        if let system {
            DesignCatalogPreviewImage(kind: .system, id: system.id) {
                Rectangle().fill(MokunTheme.panelMuted)
            }
        } else {
            Rectangle().fill(MokunTheme.panelMuted).aspectRatio(16.0 / 10.0, contentMode: .fit)
        }
    }
}
