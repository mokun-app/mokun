import CoreGraphics
import Foundation

/// One owner for the chat text size: the View menu (⌘+ / ⌘− / ⌘0), Settings › Appearance
/// and every `@AppStorage` reader share this key, default and range.
enum ChatTextSize {
    static let defaultPoints: Double = 19
    static let pointRange: ClosedRange<Int> = 11...22

    static func larger(than points: Double) -> Double { clamped(points + 1) }

    static func smaller(than points: Double) -> Double { clamped(points - 1) }

    static func clamped(_ points: Double) -> Double {
        Double(min(max(Int(points.rounded()), pointRange.lowerBound), pointRange.upperBound))
    }

    static func canGrow(_ points: Double) -> Bool { clamped(points) < Double(pointRange.upperBound) }

    static func canShrink(_ points: Double) -> Bool { clamped(points) > Double(pointRange.lowerBound) }
}

/// Answer rhythm and reading measure, all derived from the chat text size.
extension MokunType {
    /// Prose block rhythm as ratios of the chat size: one gap between any two
    /// blocks of an answer (paragraph, heading, list, code, table, quote, rule)
    /// and one gap between list items, bullet and numbered alike, nested too.
    /// Tauri mirrors these in `typeScale`.
    /// @provenance design
    static let blockGapEm: CGFloat = 0.75
    /// @provenance design
    static let listItemGapEm: CGFloat = 0.3

    static func blockGap(chatPoints: Double) -> CGFloat { CGFloat(chatPoints) * blockGapEm }

    static func listItemGap(chatPoints: Double) -> CGFloat { CGFloat(chatPoints) * listItemGapEm }

    /// Inline code is set smaller than the prose around it.
    /// @provenance design
    static let inlineCodeEm: CGFloat = 0.86
    /// Horizontal padding of the inline-code pill.
    /// @provenance design
    static let inlineCodePadEm: CGFloat = 0.36
    /// @provenance design
    static let inlineCodeRadius: CGFloat = 5

    static func inlineCodeSize(_ baseSize: Double) -> CGFloat { CGFloat(baseSize) * inlineCodeEm }
}
