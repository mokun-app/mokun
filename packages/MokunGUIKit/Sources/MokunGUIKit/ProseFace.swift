import CoreGraphics

/// The face of chat body text: answer paragraphs, lists, quotes, table cells, user messages and the
/// composer. Chat is read like a page and keeps the serif; Code is scanned (paths, identifiers, short
/// status lines), so its body is set in the system sans. Headings and titles stay in the serif on
/// both surfaces. Tauri mirrors this in `prose-face.ts`.
public enum ProseFace: Equatable, Sendable {
    case serif
    case sans

    public static func body(isCodeSurface: Bool) -> ProseFace {
        isCodeSurface ? .sans : .serif
    }

    /// Point size of body text at the chat text size. The sans has the taller x-height and reads about
    /// two points larger than the serif at the same nominal size, so it sits two points under it.
    public func bodyPoints(chatPoints: CGFloat) -> CGFloat {
        switch self {
        case .serif: chatPoints
        case .sans: Swift.max(Self.legibilityFloor, chatPoints - 2)
        }
    }

    /// The smallest body text either client sets.
    public static let legibilityFloor: CGFloat = 11
}
