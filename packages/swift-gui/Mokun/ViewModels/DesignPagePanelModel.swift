// DesignPagePanelModel.swift
// The Design tab's one docked panel at the right of the preview: three fixed tabs — Change (the picked
// element's fields, else the page's), Comments and History. Selecting needs no tool (the bar sits over the
// element); Change follows the pick, Comments and History stay where the user put them. This file holds the
// pure parts: the tabs, whether the panel is open (the user's choice per design, else the layout's default)
// and the layout rules (width, narrow overlay, fill mode). The openers live in `DesignTabStore+PagePanel.swift`,
// the views in `DesignPagePanel*.swift`.
// Mirrors Tauri `application/design-page-panel.ts`.

import CoreGraphics
import Foundation
import Observation

/// The panel's fixed tabs, in the order they are drawn.
enum DesignPanelTab: String, CaseIterable, Equatable {
    case change, comments, history
}

@MainActor
@Observable
final class DesignPagePanelStore {
    /// The tab last shown; ⌥⌘I and the bar's toggle open the panel on it.
    private(set) var tab: DesignPanelTab = .change
    /// What the user chose for the open design (the toggle, an opener); nil until they did, then the layout decides.
    private(set) var choice: Bool?
    /// The preview row beside the bar and the panel's width, as the pane measured them.
    private(set) var rowWidth: CGFloat = 0
    private(set) var panelWidth = DesignPageLayout.panelWidth.standard
    @ObservationIgnored private var designId: String?
    /// The choices of the designs opened in this app session.
    @ObservationIgnored private var choices: [String: Bool] = [:]

    /// The panel is wanted: the user's choice for this design, else open while the page keeps room beside it.
    var isOpen: Bool {
        choice ?? DesignPageLayout.opensByDefault(rowWidth: rowWidth, panelWidth: panelWidth)
    }

    /// A design is opened (or none): its panel shows what the user last chose for it, on Change.
    func showDesign(_ id: String?) {
        designId = id
        tab = .change
        choice = id.flatMap { choices[$0] }
    }

    /// Opens the panel on `next`.
    func show(_ next: DesignPanelTab) {
        tab = next
        setOpen(true)
    }

    func setOpen(_ open: Bool) {
        choice = open
        if let designId { choices[designId] = open }
    }

    func measure(rowWidth: CGFloat, panelWidth: CGFloat) {
        if self.rowWidth != rowWidth { self.rowWidth = rowWidth }
        if self.panelWidth != panelWidth { self.panelWidth = panelWidth }
    }
}

/// Widths and the rules that decide whether the panel is seen, docked or over the page.
enum DesignPageLayout {
    static let panelWidth = ColumnWidthRange(minimum: 260, standard: 300, maximum: 440)
    /// The page keeps at least this much beside a docked panel; below it the panel lies over the page.
    static let minimumPageWidth: CGFloat = 360
    /// What an overlaid panel leaves of the page's left edge.
    static let overlayEdgeGap: CGFloat = 48

    enum Presentation: Equatable { case docked, overlay }

    /// Without a choice the panel is open when the page keeps the preview's standard width beside it.
    static func opensByDefault(rowWidth: CGFloat, panelWidth: CGFloat) -> Bool {
        rowWidth > 0 && rowWidth - panelWidth >= ShellCompanion.browser.standardWidth
    }

    /// Fill mode (the preview takes the window) collapses the panel; it returns when fill mode ends.
    static func showsPanel(isOpen: Bool, previewFills: Bool) -> Bool {
        isOpen && !previewFills
    }

    /// Fill mode also takes the left design tree away, whatever the sidebar mode says.
    static func sidebarMode(_ mode: String, previewFills: Bool) -> String {
        previewFills ? "hidden" : mode
    }

    /// `rowWidth`: the preview area beside the page (the slide strip, the page, the panel).
    static func presentation(rowWidth: CGFloat, panelWidth: CGFloat) -> Presentation {
        // Before the row is measured nothing is decided: docked, so the first frame does not jump.
        guard rowWidth > 0 else { return .docked }
        return rowWidth - panelWidth >= minimumPageWidth ? .docked : .overlay
    }

    /// The stored width, kept inside its range and, over the page, inside the row.
    static func resolvedWidth(stored: CGFloat, rowWidth: CGFloat) -> CGFloat {
        let width = panelWidth.clamp(stored)
        guard presentation(rowWidth: rowWidth, panelWidth: width) == .overlay else { return width }
        return max(panelWidth.minimum, min(width, rowWidth - overlayEdgeGap))
    }

    /// Widest the drag may make the panel while the page keeps its minimum.
    static func dragMaximum(rowWidth: CGFloat) -> CGFloat {
        panelWidth.clamp(rowWidth - minimumPageWidth)
    }
}
