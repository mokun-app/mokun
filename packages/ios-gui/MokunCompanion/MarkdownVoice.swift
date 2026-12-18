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

    var usesSans: Bool { isThought || face == .sans }

    /// Point size of body words at the chat text size; a thought is already sized for the rail.
    func bodySize(proseSize: CGFloat) -> CGFloat {
        isThought ? proseSize : face.bodyPoints(chatPoints: proseSize)
    }
}
