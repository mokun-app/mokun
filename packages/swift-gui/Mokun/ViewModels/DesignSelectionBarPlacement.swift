// DesignSelectionBarPlacement.swift
// Where the selection bar sits over the page: above the picked element, below it when there is no room
// above, always inside the preview. Pure geometry in the frame's own points; the page agent reports the
// element's box in page CSS px (`selectionRect`), which the display's scale turns into points.

import CoreGraphics
import Foundation

enum DesignSelectionBarPlacement {
    /// Between the element and the bar.
    static let gap: CGFloat = 8

    struct Result: Equatable {
        let origin: CGPoint
        /// The bar sits under the element (or, with no room either side, inside its top edge).
        let isBelow: Bool
    }

    /// `anchor`: the element's box in the frame's points; `bar`: the bar's size; `bounds`: the frame the bar must stay in.
    static func place(anchor: CGRect, bar: CGSize, bounds: CGSize) -> Result {
        let maxX = max(0, bounds.width - bar.width)
        let x = min(max(anchor.midX - bar.width / 2, 0), maxX)
        let above = anchor.minY - gap - bar.height
        if above >= 0 { return Result(origin: CGPoint(x: x, y: above), isBelow: false) }
        let below = anchor.maxY + gap
        if below + bar.height <= bounds.height { return Result(origin: CGPoint(x: x, y: below), isBelow: true) }
        let inside = min(max(anchor.minY + gap, 0), max(0, bounds.height - bar.height))
        return Result(origin: CGPoint(x: x, y: inside), isBelow: true)
    }

    /// Where the bar sits without an element box (a collection the agent reports none for): centred along the frame's bottom.
    static func bottom(bar: CGSize, bounds: CGSize) -> CGPoint {
        CGPoint(x: max(0, (bounds.width - bar.width) / 2), y: max(0, bounds.height - bar.height - gap * 2))
    }

    /// Where a bar sits for the element box `rect` (CSS px), or — without a box — along the frame's bottom.
    static func origin(of rect: DesignPreviewRect?, bar: CGSize, bounds: CGSize, scale: Double) -> CGPoint {
        guard let rect else { return bottom(bar: bar, bounds: bounds) }
        return place(anchor: anchor(of: rect, scale: scale), bar: bar, bounds: bounds).origin
    }

    /// The element's box in the frame: page CSS px times what the display draws per px.
    static func anchor(of rect: DesignPreviewRect, scale: Double) -> CGRect {
        CGRect(x: rect.x * scale, y: rect.y * scale, width: rect.width * scale, height: rect.height * scale)
    }
}

/// What the selection bar reads and calls on the surface it sits in: the Design tab (`DesignTabStore`) and
/// the chat Canvas (`ChatCanvasDesign`) hand it their own stores, so the bar is one component.
@MainActor
protocol DesignSelectBarModel: AnyObject {
    var select: DesignSelectStore { get }
    var comments: DesignCommentsStore { get }
    var edits: DesignEditStore { get }
    var quickEdit: DesignQuickEditStore { get }
    var history: DesignPageHistoryStore { get }
    var versions: DesignVersionsStore { get }
    var shownPage: DesignPreviewPage? { get }
    /// Why a quick edit waits; nil when it can be sent.
    var quickEditLock: String? { get }
    func stepHistory(_ step: DesignHistoryStep)
    func sendQuickEdit(_ sentence: String, pick: DesignPreviewPick, shownChat: String?) async -> Bool
}

extension DesignTabStore: DesignSelectBarModel {}

extension ChatCanvasDesign: DesignSelectBarModel {}

/// What a "Changed by Mokun" tag does on either surface: its two buttons name the run that wrote the change.
extension DesignSelectBarModel {
    /// "Undo": takes that run back (a change on top of it refuses as stale; the runtime's words show inline).
    func undoQuickEdit(runId: String) {
        edits.flushThen { [history] in Task { await history.perform(.undo, expecting: runId) } }
    }

    /// "View before": the page as it was before that run, in the earlier-version view.
    func viewBeforeQuickEdit(runId: String) {
        edits.flushThen { [versions] in Task { await versions.show(runId: runId) } }
    }
}
