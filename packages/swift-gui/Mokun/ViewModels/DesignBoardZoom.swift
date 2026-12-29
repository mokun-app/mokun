// DesignBoardZoom.swift
// The design's board and the page zoomed into from it, as one small value
// type. The board stays mounted for as long as it is open, over the one live
// preview; a double-click on a tile makes the page grow out of the tile once
// it has painted (`entering` → `zoomed`), and Esc or the path makes it fall
// back into it (`leaving` → `out`). While a page is over the board it owns
// pointer, keys and Cmd-Z; the board gets them back only when it is `out`.
// The Tauri client runs the same machine (`design-board-zoom.ts`).

import CoreGraphics
import Foundation

struct DesignBoardZoom: Equatable {
    enum Stage: Equatable {
        case out, entering, zoomed, leaving
    }

    /// The board is up, over the preview.
    private(set) var isOpen = false
    private(set) var stage: Stage = .out
    /// The tile the page grows out of and falls back into, in the board's own coordinates.
    private(set) var from: CGRect?
    /// How many times a zoom has ended back on the board: the board's editor takes the keys back on each.
    private(set) var returns = 0

    init(returns: Int = 0) {
        self.returns = returns
    }

    /// Brings the board up; with a page over it, that page falls back into its tile.
    mutating func open() {
        leave()
        isOpen = true
    }

    mutating func close() {
        self = DesignBoardZoom(returns: returns)
    }

    /// Only the board takes a double-click: a page already over it owns the pointer.
    mutating func focus(from tile: CGRect) {
        guard isOpen, stage == .out else { return }
        stage = .entering
        from = tile
    }

    /// The zoom's animation ended.
    mutating func settle() {
        switch stage {
        case .entering: stage = .zoomed
        case .leaving:
            stage = .out
            from = nil
            returns += 1
        case .out, .zoomed: break
        }
    }

    mutating func leave() {
        guard stage == .entering || stage == .zoomed else { return }
        stage = .leaving
    }

    /// A page is on screen over the board: still growing out, shown, or falling back.
    var pageOverBoard: Bool { isOpen && stage != .out }

    /// The board takes neither clicks nor keys while a page is over it.
    var boardIsInert: Bool { pageOverBoard }

    /// The board has the keys, so Cmd-Z and the zoom chords are not the page's.
    var boardOwnsKeys: Bool { isOpen && !pageOverBoard }

    /// How long the zoom takes before `settle()`: the cross-fade's length under Reduce Motion.
    @MainActor
    static func duration(reduceMotion: Bool) -> TimeInterval {
        reduceMotion ? MokunMotion.standardDuration : MokunMotion.zoomDuration
    }

    /// How long a page that has not painted is waited for before it grows anyway: the paint gate's budget, and a little more.
    static let revealWait: TimeInterval = DesignPaintProbe.budget + 1

    /// What the board's opening onto the page does. `painted` is the page of the zoom on screen (its own document,
    /// not the one before it): until then the board stays whole, its tile's picture standing in, so a zoom never
    /// shows a blank frame or the page before. A page that was never shown has nothing to fall back with.
    enum Pose: Equatable {
        case hidden, waiting, grow, shown, fall
    }

    static func pose(stage: Stage, painted: Bool) -> Pose {
        switch stage {
        case .out: .hidden
        case .entering: painted ? .grow : .waiting
        case .zoomed: .shown
        case .leaving: painted ? .fall : .hidden
        }
    }

    /// The opening in the board at `progress` (0: the tile, 1: the whole board), in the board's coordinates;
    /// `origin` is where the board editor sits inside the board (below its header).
    static func opening(tile: CGRect, origin: CGPoint, in size: CGSize, progress: CGFloat) -> CGRect {
        let from = tile.offsetBy(dx: origin.x, dy: origin.y)
        let to = CGRect(origin: .zero, size: size)
        let t = min(max(progress, 0), 1)
        return CGRect(
            x: from.minX + (to.minX - from.minX) * t, y: from.minY + (to.minY - from.minY) * t,
            width: from.width + (to.width - from.width) * t, height: from.height + (to.height - from.height) * t
        )
    }
}
