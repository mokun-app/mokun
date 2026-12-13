import CoreGraphics
import Foundation

/// Pure geometry of the floating table of contents: which dashes the
/// collapsed strip draws, how tightly, and which entry is current.
enum ConversationOutlinePolicy {
    static let dashHeight: CGFloat = 2
    static let preferredGap: CGFloat = 9
    static let minimumGap: CGFloat = 3
    /// Fewer entries than this float no outline.
    static let minimumEntryCount = 3
    /// The outline is shown for this many entries; the rows probe the scroll
    /// position only while it is, so a short chat pays nothing per frame.
    static func isActive(entryCount: Int) -> Bool { entryCount >= minimumEntryCount }

    /// Transcripts narrower than this float no outline.
    static let minimumTranscriptWidth: CGFloat = 520
    /// The collapsed strip may use this share of the transcript height.
    static let maxStripHeightRatio: CGFloat = 0.4

    struct Strip: Equatable {
        /// Entry indexes that get a dash (every n-th when compressed).
        let dashEntryIndexes: [Int]
        let gap: CGFloat
        /// Entries per dash (1 = every entry).
        let stride: Int
    }

    /// Fit `count` dashes into `maxHeight`: shrink the gap first, then show
    /// every n-th entry (the card still lists all of them).
    static func strip(count: Int, maxHeight: CGFloat) -> Strip {
        guard count > 0 else { return Strip(dashEntryIndexes: [], gap: preferredGap, stride: 1) }
        guard count > 1 else { return Strip(dashEntryIndexes: [0], gap: preferredGap, stride: 1) }
        let available = max(0, maxHeight)
        let fittedGap = (available - CGFloat(count) * dashHeight) / CGFloat(count - 1)
        if fittedGap >= minimumGap {
            return Strip(
                dashEntryIndexes: Array(0..<count),
                gap: min(preferredGap, fittedGap.rounded(.down)),
                stride: 1
            )
        }
        let maxDashes = max(1, Int((available + minimumGap) / (dashHeight + minimumGap)))
        let stride = Int((Double(count) / Double(maxDashes)).rounded(.up))
        return Strip(
            dashEntryIndexes: Array(Swift.stride(from: 0, to: count, by: stride)),
            gap: minimumGap,
            stride: stride
        )
    }

    /// The dash that stands for `entryIndex` in a compressed strip.
    static func dashEntryIndex(for entryIndex: Int, in strip: Strip) -> Int {
        (entryIndex / max(1, strip.stride)) * max(1, strip.stride)
    }

    /// Top of the dash at `slot` (its position in `dashEntryIndexes`) from the
    /// strip's first dash.
    static func dashOffset(slot: Int, in strip: Strip) -> CGFloat {
        CGFloat(max(0, slot)) * (dashHeight + strip.gap)
    }

    // MARK: Lens (dash lengths)

    /// A dash at rest; chapters a step longer.
    static let restDashWidth: CGFloat = 8
    static let chapterDashWidth: CGFloat = 12
    /// The dash at the focus.
    static let peakDashWidth: CGFloat = 24
    /// How many slots the lens reaches on each side (Gaussian σ, in slots).
    static let lensSpread: Double = 1.6

    /// 1 at the focus, falling smoothly to 0 over a few slots on each side —
    /// like the Dock's magnification. `focus` is a fractional slot (the
    /// pointer between two dashes); nil = no lens.
    static func lensEmphasis(slot: Int, focus: Double?) -> Double {
        guard let focus else { return 0 }
        let distance = Double(slot) - focus
        return exp(-(distance * distance) / (2 * lensSpread * lensSpread))
    }

    /// Length of the dash at `slot`: its rest length grown toward the peak by
    /// the pointer's lens; without a lens every dash keeps its rest length.
    static func dashWidth(slot: Int, focus: Double?, isChapter: Bool) -> CGFloat {
        let rest = isChapter ? chapterDashWidth : restDashWidth
        return rest + (peakDashWidth - rest) * CGFloat(lensEmphasis(slot: slot, focus: focus))
    }

    /// Tone of the dash at `slot`: the lens while it is up (`focus`), else
    /// only the current entry stands out — at rest the strip is small, even
    /// dashes with the reader's place a little darker.
    static func dashTone(slot: Int, focus: Double?, currentSlot: Int?) -> Double {
        if focus != nil { return lensEmphasis(slot: slot, focus: focus) }
        return slot == currentSlot ? 1 : 0
    }

    /// The fractional slot under a pointer `y` measured from the first dash's
    /// top, clamped to the strip.
    static func focus(atY y: CGFloat, in strip: Strip) -> Double? {
        guard !strip.dashEntryIndexes.isEmpty else { return nil }
        let pitch = dashHeight + strip.gap
        let slot = Double((y - dashHeight / 2) / pitch)
        return min(Double(strip.dashEntryIndexes.count - 1), max(0, slot))
    }

    /// While reading, the probe line sits this share of the viewport height
    /// below its top: the entry whose section crosses it is the one being read.
    static let readingProbeRatio: CGFloat = 0.3
    /// At the transcript's end the line has slid down to here, so the last
    /// sections (too short to reach the reading line) still become current.
    static let endProbeRatio: CGFloat = 0.9

    /// The probe line's share of the viewport: `readingProbeRatio` until the
    /// last viewport-height of scroll, then sliding linearly to
    /// `endProbeRatio` at the bottom (it moves with the scroll, never back).
    static func probeRatio(distanceFromBottom: CGFloat, visibleHeight: CGFloat) -> CGFloat {
        guard visibleHeight > 0 else { return readingProbeRatio }
        let approach = 1 - min(1, max(0, distanceFromBottom) / visibleHeight)
        return readingProbeRatio + (endProbeRatio - readingProbeRatio) * approach
    }

    /// Whether a transcript row crosses the probe line. `viewport` is the
    /// scroll view's visible rect in the row's own coordinates
    /// (`GeometryProxy.bounds(of: .scrollView)`), nil outside a scroll view.
    static func rowCrossesProbe(viewport: CGRect?, rowHeight: CGFloat, probeRatio: CGFloat) -> Bool {
        guard let viewport, viewport.height > 0, rowHeight > 0 else { return false }
        let probeY = viewport.minY + viewport.height * probeRatio
        return probeY >= 0 && probeY < rowHeight
    }

    /// Index of the visual row under `probeY` (document coordinates), given
    /// the rows' heights top to bottom. Nil for an empty transcript.
    static func rowIndex(atDocumentY probeY: CGFloat, heights: [CGFloat]) -> Int? {
        guard !heights.isEmpty else { return nil }
        var top: CGFloat = 0
        for (index, height) in heights.enumerated() {
            if probeY < top + height { return index }
            top += height
        }
        return heights.count - 1
    }

    /// A clicked entry. It stays the focused line while the jump scrolls in
    /// and afterwards, even when the scroll probe settles on a neighbor (a
    /// short entry, the transcript's end) — until the reader scrolls away.
    struct Selection: Equatable {
        let index: Int
        let at: Date
    }

    /// Scroll changes this soon after a click belong to the jump itself.
    static let selectionSettle: TimeInterval = 0.8

    /// The selection after the scroll-derived entry changed to `derived`:
    /// released once the probe reaches it or on a later (reader) scroll.
    static func selection(_ selection: Selection?, afterScrollTo derived: Int?, now: Date) -> Selection? {
        guard let selection, derived != selection.index else { return nil }
        return now.timeIntervalSince(selection.at) < selectionSettle ? selection : nil
    }

    /// The current entry: the last one whose anchor row starts at or above the
    /// probed row. An anchor older than the loaded window (`nil` row) counts
    /// as above. Nil when the reader is above every entry.
    static func currentEntryIndex(anchorRows: [Int?], probedRow: Int?) -> Int? {
        guard let probedRow else { return anchorRows.isEmpty ? nil : anchorRows.count - 1 }
        var current: Int?
        for (index, row) in anchorRows.enumerated() {
            if let row, row > probedRow { break }
            current = index
        }
        return current
    }
}
