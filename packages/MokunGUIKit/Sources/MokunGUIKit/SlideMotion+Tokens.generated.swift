// GENERATED from contracts/motion.json by scripts/design/generate-motion.mjs — do not edit; run `npm run motion:generate`.

import CoreGraphics
import Foundation

/// A CSS cubic-bezier as `Animation.timingCurve` takes it.
public struct SlideMotionCurve: Sendable {
    public let x1: Double
    public let y1: Double
    public let x2: Double
    public let y2: Double
}

/// The `slide` numbers of `contracts/motion.json`, shared by the Mac and the Companion.
public enum SlideMotionTokens {
    public static let outDuration: TimeInterval = 0.2
    public static let outCurve = SlideMotionCurve(x1: 0.4, y1: 0, x2: 1, y2: 1)
    public static let lift: CGFloat = 6
    public static let outBlur: CGFloat = 2
    public static let inDuration: TimeInterval = 0.62
    public static let inDelay: TimeInterval = 0.14
    public static let inCurve = SlideMotionCurve(x1: 0.16, y1: 1, x2: 0.3, y2: 1)
    public static let drop: CGFloat = 8
    public static let inBlur: CGFloat = 3
}
