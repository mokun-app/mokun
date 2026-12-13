// DesignTabStore+Board.swift
// The Design tab's side of the shared whiteboard editor on the design's board:
// a page element's picture (the runtime's thumbnail, cached against the page's
// write time) and what going into a page element does — the one live page view
// is the preview, so the board's tiles are pictures and a double-click zooms
// into the page there: the preview comes over the board, which stays mounted
// (`DesignBoardZoom`). A page element's "Hide from board" asks the runtime to
// keep the page off the board.

import AppKit
import Foundation

extension DesignTabStore: WhiteboardPageHost {
    func pageThumbnail(page: String, device: String?) async -> String? {
        guard let client, let (sessionId, ref) = DesignBoardStore.splitPageRef(page),
              let modifiedAt = board.modifiedAt[page] else { return nil }
        let project = openProjectId
        let url = await board.pictures.picture(page: page, device: device, modifiedAt: modifiedAt) {
            try await client.designPageThumbnail(sessionId: sessionId, ref: ref, device: device)
        }
        // A picture for the design the user has left is dropped.
        return openProjectId == project ? url : nil
    }

    func focusPage(page: String, device: String?, rect: CGRect) {
        guard boardZoom.isOpen, boardZoom.stage == .out,
              let listed = allPages.first(where: { $0.id == page }) else { return }
        selectPage(listed.id)
        if let device, DesignPreviewDevice.all.contains(where: { $0.id == device }) { setDevice(device) }
        boardZoom.focus(from: rect)
        // The board's web view gives up the keys at once; the page takes them when it is up.
        NSApp.keyWindow?.makeFirstResponder(nil)
        preview.requestFocus()
    }

    /// The page the zoom is into is up in the one live preview: that page's own document has painted (not the one a
    /// load is still replacing), or its load failed and the failure is what there is to show.
    var zoomedPageIsUp: Bool {
        guard let page = selectedPage, let target = preview.target, target.ref == page.ref,
              page.sessionId.isEmpty || target.sessionId == page.sessionId else { return false }
        return preview.paint.isPainted || preview.loadError != nil
    }

    /// "‹ Design › Page" is shown: over a zoomed page it goes back to the board, and on the plain preview of
    /// a design with several pages it opens the board.
    var offersBoardPath: Bool {
        selectedPage != nil && (boardZoom.pageOverBoard || (!boardZoom.isOpen && allPages.count >= 2))
    }

    /// The board is up (setting it opens or closes the board; a close ends a zoom too).
    var isBoardOpen: Bool {
        get { boardZoom.isOpen }
        set {
            if newValue { boardZoom.open() } else { boardZoom.close() }
        }
    }

    func hidePage(page: String) {
        Task { await board.setHidden(true, page: page) }
    }
}
