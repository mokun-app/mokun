// GENERATED from contracts/motion.json by scripts/design/generate-motion.mjs — do not edit; run `npm run motion:generate`.

import CoreGraphics
import Foundation

/// A CSS cubic-bezier as `Animation.timingCurve` takes it.
struct MokunBezier {
    let x1: Double
    let y1: Double
    let x2: Double
    let y2: Double
}

/// The numbers of `contracts/motion.json`; `MokunMotion` turns them into animations.
enum MokunMotionTokens {
    static let quickDuration: TimeInterval = 0.12
    static let quickCurve = MokunBezier(x1: 0, y1: 0, x2: 0.58, y2: 1)
    static let standardDuration: TimeInterval = 0.18
    static let standardCurve = MokunBezier(x1: 0.42, y1: 0, x2: 0.58, y2: 1)
    static let fadeDuration: TimeInterval = 0.35
    static let fadeCurve = MokunBezier(x1: 0, y1: 0, x2: 0.58, y2: 1)
    static let zoomDuration: TimeInterval = 0.28
    static let zoomCurve = MokunBezier(x1: 0.42, y1: 0, x2: 0.58, y2: 1)
    static let pressSpringResponse: Double = 0.22
    static let pressSpringDamping: Double = 0.7
    static let sendSpringResponse: Double = 0.34
    static let sendSpringDamping: Double = 0.82
    static let pressScale: CGFloat = 0.97
    static let appearRise: CGFloat = 4
    static let aliveBreathPeriod: TimeInterval = 2.8
    static let aliveMinOpacity: Double = 0.25
    static let aliveCaretPeriod: TimeInterval = 1.6
}
