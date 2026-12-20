import MokunGUIKit
import SwiftUI

extension EnvironmentValues {
    /// The face of chat body text on the surface being read (`ProseFace.body`); the transcript sets it once.
    @Entry var proseFace: ProseFace = .serif
}

/// How one markdown view sets its words: the surface's body face for an answer, or the quiet system
/// face of a thought. Headings are not part of it: they stay in the serif on every surface.
struct MarkdownVoice: Equatable {
    let face: ProseFace
    /// A thought reads quieter than an answer: `railInk`, system face at the size it is given.
    let isThought: Bool

    init(face: ProseFace, isThought: Bool) {
        self.face = face
        self.isThought = isThought
    }

    /// Point size of body words at the chat text size; a thought is already sized for the rail.
    func bodySize(proseSize: CGFloat) -> CGFloat {
        isThought ? proseSize : face.companionBodyPoints(chatPoints: proseSize)
    }

    /// The face of body words at `size`: a Code answer's sans scales like the serif (`proseSans`), a
    /// thought is rail text in the chrome face.
    func bodyFont(_ size: CGFloat, weight: Font.Weight = .regular, italic: Bool = false) -> CompanionFont {
        if isThought { return CompanionTheme.chrome(size, weight: weight) }
        switch face {
        case .sans: return CompanionTheme.proseSans(size, weight: weight)
        case .serif: return italic ? CompanionTheme.proseItalic(size) : CompanionTheme.prose(size, weight: weight)
        }
    }
}

extension ProseFace {
    /// SF Pro beside Palatino at one nominal size: cap height and line width match, only the x-height is
    /// ~12 % taller (measured at 17 pt: x 8.95 vs 8.01, cap 11.98 vs 11.81, sample line 339 vs 342 pt).
    /// Shrinking the sans by the whole x-height gap (`bodyPoints`, two under at 17 pt) leaves it a size
    /// smaller than the serif beside a phone's 17 pt chat text; the midpoint of both measures reads level.
    /// @provenance measured
    static let companionSansScale: CGFloat = 0.94

    /// Point size of Companion body text at the chat text size.
    func companionBodyPoints(chatPoints: CGFloat) -> CGFloat {
        switch self {
        case .serif: chatPoints
        case .sans: Swift.max(Self.legibilityFloor, chatPoints * Self.companionSansScale)
        }
    }
}
