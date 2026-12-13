// DesignTabStore+PagePanel.swift
// The openers of the page panel (`DesignPagePanel.swift`): a tab switches in place, the toggle (⌥⌘I, the
// bar) opens it on the tab it last showed. Change follows the pick — the element's fields, else the page's.
// Mirrors Tauri `app/use-design-page-panel.ts`.

import Foundation

extension DesignTabStore {
    /// The panel is on screen: wanted, and not collapsed by fill mode.
    var showsPagePanel: Bool {
        DesignPageLayout.showsPanel(isOpen: pagePanel.isOpen, previewFills: preview.isExpanded)
    }

    /// Change shows the picked element's fields; with no pick, the page's.
    var changeShowsElement: Bool { select.picked != nil }

    /// A tab of the panel. Comments and History act on the page, not on one edit session, so showing them
    /// writes what the selection changed and ends it (`DesignSelectStore.close`). The panel needs room, so it
    /// takes the preview out of fill mode.
    func showPanelTab(_ tab: DesignPanelTab) {
        if tab != .change { select.close() }
        preview.isExpanded = false
        pagePanel.show(tab)
    }

    /// The composer's design-system chip while no page exists: Change opens, a second press closes.
    func toggleChangeTab() {
        if showsPagePanel && pagePanel.tab == .change { pagePanel.setOpen(false) } else { showPanelTab(.change) }
    }

    /// The panel toggle (⌥⌘I, the bar) in the Design tab.
    func togglePagePanel() {
        if showsPagePanel {
            pagePanel.setOpen(false)
        } else {
            preview.isExpanded = false
            pagePanel.setOpen(true)
        }
    }

    /// The Design preview picks without a tool: it is on while a page is shown and nothing locks it (viewing an
    /// earlier version, a draft being written), and not over the board's overview, where a click opens a page.
    var wantsSelection: Bool {
        selectedPage != nil && preview.target != nil && actionLock() == nil
            && (!isBoardOpen || boardZoom.pageOverBoard)
    }

    /// Brings the page agent's sticky mode in line with `wantsSelection`.
    func syncSelection() {
        select.setArmed(wantsSelection)
    }
}
