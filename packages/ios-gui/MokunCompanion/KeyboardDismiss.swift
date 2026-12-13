import SwiftUI
import UIKit

/// The one way the app hides the keyboard. The composer is a `UITextView`, outside SwiftUI focus, so
/// this asks whichever field holds the keyboard to give it up.
@MainActor
enum KeyboardDismiss {
    static func now() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }

    /// How far a finger must travel down over the composer before the keyboard goes: past a tap's
    /// wobble, short of a deliberate stroke.
    static let swipeDistance: CGFloat = 24
    /// Points per second at release: a flick, not the slow pull of a selection handle or the caret.
    static let swipeSpeed: CGFloat = 300

    /// A mostly downward flick of at least `swipeDistance`; a sideways, upward or slow one leaves it up.
    static func isSwipeDown(translation: CGPoint, velocity: CGPoint) -> Bool {
        translation.y >= swipeDistance && translation.y > abs(translation.x) && velocity.y >= swipeSpeed
    }
}

extension View {
    /// A tap here hides the keyboard as well as doing whatever it does (a link, a row, a button).
    func dismissesKeyboardOnTap() -> some View {
        simultaneousGesture(TapGesture().onEnded { KeyboardDismiss.now() })
    }
}
