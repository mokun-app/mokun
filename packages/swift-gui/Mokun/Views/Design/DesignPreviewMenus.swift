import SwiftUI

/// The bar's page field ("Variant ▾"): every design of the project (artifact folder) with its pages, the
/// shown one checked, and the board where they are arranged together. It is drawn as a field that takes the
/// bar's free width, like the browser pane's address field, and shows the page's label (a deck's slide title)
/// with the slide or film position at its trailing end (`DesignPageField`).
struct DesignVariantMenu: View {
    /// A page chosen under "Combine with…"; the bar asks before anything runs.
    let onBlend: (DesignBlendChoice) -> Void
    /// "Second version…" or a page to compare with.
    let onVersion: (DesignVersionChoice) -> Void

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        let page = store.selectedPage
        let field = DesignPageField.make(
            pageLabel: page?.label ?? String(localized: "No page yet"),
            slides: store.deckStripSlides, deck: store.preview.deckPosition
        )
        HStack(spacing: 6) {
            MokunMenuButton(
                content: menuRows,
                label: {
                    HStack(spacing: 6) {
                        MokunSymbolImage(name: "square.on.square", pointSize: MokunIconSize.control, weight: .semibold)
                            .foregroundStyle(MokunTheme.inkMuted)
                        Text(verbatim: field.title)
                            .font(MokunType.chrome(MokunType.label, weight: .medium))
                            .foregroundStyle(MokunTheme.ink)
                            .lineLimit(1)
                            .truncationMode(.tail)
                        Spacer(minLength: 0)
                        MokunSymbolImage(name: "chevron.down", pointSize: MokunIconSize.tiny, weight: .bold)
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    .frame(maxHeight: .infinity)
                    .contentShape(Rectangle())
                },
                help: page.map { String(localized: "Variant: \($0.label) — \($0.ref)") } ?? String(localized: "The pages of this design appear here")
            )
            .frame(maxWidth: .infinity)
            .disabled(store.units.isEmpty)
            .accessibilityLabel(Text(verbatim: field.title))
            DesignPageFieldReadout(host: store.preview, field: field)
        }
        .mokunHeaderFieldChrome()
        .frame(maxWidth: .infinity)
        .layoutPriority(1)
    }

    @ViewBuilder
    private func menuRows() -> some View {
        // A design with one page is one row: its folder name would only
        // repeat the page title as a header. Designs with several pages
        // get a header and a divider before the next.
        ForEach(Array(store.units.enumerated()), id: \.element.id) { index, unit in
            if index > 0, unit.pages.count > 1 || store.units[index - 1].pages.count > 1 { Divider() }
            if store.units.count > 1, unit.pages.count > 1 { DesignMenuHeader(title: unit.label) }
            pageButtons(unit)
        }
        if !store.allPages.isEmpty {
            Divider()
            Button {
                store.isBoardOpen = true
            } label: {
                Label("Open the board", systemImage: "square.grid.2x2")
            }
            DesignBlendRows(onPick: onBlend)
            DesignVersionRows(onPick: onVersion)
        }
    }

    private func pageButtons(_ unit: DesignPreviewUnit) -> some View {
        ForEach(unit.pages) { entry in
            Button {
                store.selectPage(entry.id)
                store.preview.requestFocus()
            } label: {
                // Every row keeps the icon column, so checked and unchecked titles align.
                Label {
                    HStack(spacing: 6) {
                        Text(entry.label)
                        if let drift = entry.drift { DesignDriftBadge(drift: drift) }
                    }
                } icon: {
                    Image(systemName: "checkmark").opacity(entry.id == store.selectedPageId ? 1 : 0)
                        .accessibilityHidden(true)
                }
            }
        }
    }
}

/// The two pages of a combination waiting for the person's yes.
struct DesignBlendChoice: Equatable {
    let shown: DesignPreviewPage
    let other: DesignPreviewPage
}

/// "Combine with…": the shown page combined with another one into a new variant — the last group of the
/// variant menu. The themed menu has no submenus: the other pages are rows, the first few. A row only
/// chooses: the run starts from the confirmation.
struct DesignBlendRows: View {
    static let rows = 8

    let onPick: (DesignBlendChoice) -> Void

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        // Why the requests that put Mokun to work wait: an earlier version is shown, or it is already working.
        let lock = store.actionLock(running: apiService.currentState?.generating == true)
        if !store.blendPartners.isEmpty {
            Divider()
            DesignMenuHeader(title: String(localized: "Combine with…"))
            ForEach(store.blendPartners.prefix(Self.rows)) { other in
                Button {
                    if let shown = store.shownPage { onPick(DesignBlendChoice(shown: shown, other: other)) }
                } label: {
                    Label(other.label, systemImage: DesignActionKind.blend.systemImage)
                }
                .help(lock ?? DesignActionKind.blend.help)
                .disabled(lock != nil)
            }
        }
    }
}

/// A group title inside a Mokun menu (the themed menu has no `Section` chrome).
struct DesignMenuHeader: View {
    let title: String

    var body: some View {
        Text(title)
            .font(MokunType.chrome(MokunType.caption, weight: .semibold))
            .foregroundStyle(MokunTheme.inkMuted)
            .lineLimit(1)
            .padding(.horizontal, MokunMenuMetrics.rowInsetX)
            .padding(.top, 10)
            .padding(.bottom, 4)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

/// "Fit ▾" with the canvas zoom: the device the page renders at. The chat
/// Canvas's header shows it; it passes where the choice goes.
struct DesignDeviceMenu: View {
    let device: String
    let zoom: DesignCanvasZoom
    /// How large the page is drawn now ("Fit · 64%"), once the slot has a size.
    let shownZoom: Double?
    let showsTitle: Bool
    let onDevice: (String) -> Void
    let onZoom: (DesignCanvasZoom) -> Void

    var body: some View {
        let current = DesignPreviewDevice.named(device)
        MokunToolbarLabelMenu(
            title: .verbatim(DesignPreviewDevice.title(device: device, zoom: shownZoom)),
            systemImage: current.systemImage,
            help: "Device view and zoom · ⌘+ ⌘− ⌘0 in the page",
            showsTitle: showsTitle
        ) {
            DesignDeviceRows(device: device, zoom: zoom, onDevice: onDevice, onZoom: onZoom)
        }
    }
}

/// The rows of the Canvas's device menu: the devices, then the zoom. Its menu and the "…" menu, where the
/// button folds, show the same rows.
struct DesignDeviceRows: View {
    let device: String
    let zoom: DesignCanvasZoom
    let onDevice: (String) -> Void
    let onZoom: (DesignCanvasZoom) -> Void

    var body: some View {
        DesignDeviceListRows(device: device, onDevice: onDevice)
        Divider()
        DesignZoomRows(zoom: zoom, onZoom: onZoom)
    }
}

/// "Device" and its choices, the shown one checked.
struct DesignDeviceListRows: View {
    let device: String
    let onDevice: (String) -> Void

    var body: some View {
        DesignMenuHeader(title: String(localized: "Device"))
        ForEach(DesignPreviewDevice.all) { entry in
            Button {
                onDevice(entry.id)
            } label: {
                Label(entry.title, systemImage: entry.id == DesignPreviewDevice.named(device).id ? "checkmark" : entry.systemImage)
            }
        }
    }
}

/// "Zoom" and its choices.
struct DesignZoomRows: View {
    let zoom: DesignCanvasZoom
    let onZoom: (DesignCanvasZoom) -> Void

    var body: some View {
        DesignMenuHeader(title: String(localized: "Zoom"))
        DesignZoomMenuItems(current: zoom, onPick: onZoom)
    }
}

/// The zoom part of "Fit ▾": fit the page to the slot, or a fixed scale.
struct DesignZoomMenuItems: View {
    let current: DesignCanvasZoom
    let onPick: (DesignCanvasZoom) -> Void

    static let choices: [DesignCanvasZoom] = [.fit] + DesignCanvasZoom.steps.map { .scale($0) }

    var body: some View {
        ForEach(Self.choices, id: \.self) { zoom in
            Button {
                onPick(zoom)
            } label: {
                Label(zoom == .fit ? String(localized: "Zoom to fit") : zoom.label, systemImage: icon(zoom))
            }
        }
    }

    private func icon(_ zoom: DesignCanvasZoom) -> String {
        if zoom == current { return "checkmark" }
        return zoom == .fit ? "arrow.up.left.and.down.right.magnifyingglass" : "magnifyingglass"
    }
}

/// "Comments": a toggle with the number of open comments; in the chat Canvas it is comment mode, which lists
/// them in a panel, where "Hand … to Mokun" sends them. As in Tauri (`DesignCommentButton`).
struct DesignCommentsToggle: View {
    let count: Int
    let isActive: Bool
    let showsTitle: Bool
    let help: LocalizedStringResource
    let action: () -> Void

    var body: some View {
        MokunToolbarLabelButton(
            title: .verbatim(count > 0 ? String(localized: "Comments · \(count)") : MokunAction.designComment.text()),
            systemImage: MokunAction.designComment.symbol,
            help: help,
            isActive: isActive,
            showsTitle: showsTitle,
            action: action
        )
        .overlay(alignment: .topTrailing) {
            if !showsTitle && count > 0 {
                Text("\(count)")
                    .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                    .offset(x: 2, y: -2)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
    }
}

/// "Present ▾": the page alone full screen, or every variant with the arrow keys.
struct DesignPresentMenu: View {
    /// The slides are being read: a second click would open the presentation twice.
    @State private var isOpeningPresentation = false
    let showsTitle: Bool
    let barLock: String?

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let lock = barLock ?? store.presentLock(connected: pageContext != nil)
        MokunToolbarLabelMenu(
            title: MokunAction.designPresent.label,
            systemImage: MokunAction.designPresent.symbol,
            help: .verbatim(lock ?? String(localized: "Present this page full screen")),
            showsTitle: showsTitle,
            primaryAction: lock == nil ? presentPage : {}
        ) {
            Button("Present this page", action: presentPage)
                .disabled(lock != nil)
            if let unit = store.selectedUnit, unit.pages.count > 1 {
                Button("Present all variants") { presentVariants(unit) }
                    .help("Step through the variants with ← →")
                    .disabled(lock != nil)
            }
        }
    }

    /// The design's chat: its pages come from that chat's folder.
    private var pageContext: ArtifactPageContext? {
        ArtifactPageContext(api: apiService, sessionId: store.preview.target?.sessionId)
    }

    private func presentPage() {
        guard !isOpeningPresentation, store.presenter?.hasEnded != false,
              let page = store.selectedPage, let context = pageContext else { return }
        isOpeningPresentation = true
        Task {
            await DeckPresenterWindows.present(page, store: store, context: context)
            isOpeningPresentation = false
        }
    }

    private func presentVariants(_ unit: DesignPreviewUnit) {
        guard let context = pageContext else { return }
        Self.presentVariants(unit, store: store, context: context)
    }

    /// Every variant of the design full screen: from the shown page, along the board's arrows.
    static func presentVariants(_ unit: DesignPreviewUnit, store: DesignTabStore, context: ArtifactPageContext) {
        let urls = store.presentationOrder(of: unit).map { URL(fileURLWithPath: $0.absolutePath) }
        ArtifactWindowManager.presentFullScreen(urls: urls, start: 0, title: unit.label, context: context)
    }
}
