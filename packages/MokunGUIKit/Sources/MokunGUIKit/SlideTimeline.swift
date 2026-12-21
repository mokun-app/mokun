import CoreGraphics
import Foundation
import SwiftUI

/// The timing arithmetic of the `slide` motion (`contracts/motion.json`), kept pure so it is testable.
public enum SlideTimeline {
    /// From the change until the new text is at rest.
    public static var total: TimeInterval { SlideMotionTokens.inDelay + SlideMotionTokens.inDuration }

    /// How far a new piece has come `elapsed` seconds after the change: 0 while it waits, 1 at rest.
    public static func enterProgress(after elapsed: TimeInterval) -> Double {
        let run = (elapsed - SlideMotionTokens.inDelay) / SlideMotionTokens.inDuration
        guard run > 0 else { return 0 }
        guard run < 1 else { return 1 }
        return value(of: SlideMotionTokens.inCurve, at: run)
    }

    /// `y` of a CSS cubic-bezier at time fraction `x` (bisection on the curve's own parameter).
    public static func value(of curve: SlideMotionCurve, at x: Double) -> Double {
        func coordinate(_ t: Double, _ a: Double, _ b: Double) -> Double {
            let u = 1 - t
            return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t
        }
        var low = 0.0
        var high = 1.0
        for _ in 0..<40 {
            let mid = (low + high) / 2
            if coordinate(mid, curve.x1, curve.x2) < x { low = mid } else { high = mid }
        }
        return coordinate((low + high) / 2, curve.y1, curve.y2)
    }
}

extension SlideMotionCurve {
    func animation(duration: TimeInterval) -> Animation {
        .timingCurve(x1, y1, x2, y2, duration: duration)
    }
}

/// Where the four pieces of a changing line sit: the stable start, the part that is leaving and the part
/// that arrives (both from the same x), and the stable end.
struct SlideLineGeometry: Equatable {
    var prefix: CGFloat
    var leaving: CGFloat
    var entering: CGFloat
    var suffix: CGFloat

    /// A longer line takes its new width at once; a shorter one holds the old width until `shrink` runs.
    func slot(shrink: Double) -> CGFloat {
        entering >= leaving ? entering : leaving + (entering - leaving) * shrink
    }

    func totalWidth(shrink: Double) -> CGFloat { prefix + slot(shrink: shrink) + suffix }

    /// The end glides from where the old middle ended to where the new one ends.
    func suffixX(glide: Double) -> CGFloat { prefix + leaving + (entering - leaving) * glide }
}
