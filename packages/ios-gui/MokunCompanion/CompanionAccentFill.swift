import SwiftUI

/// The raised apricot surface every filled accent control shares (chips, the plus circle, send,
/// prominent buttons): mirrors the Mac `MokunAccentFill`. Content on it is `onAccent`, never white.
struct CompanionAccentFill<S: InsettableShape>: View {
    let shape: S
    var isPressed = false

    var body: some View {
        shape
            .fill(
                LinearGradient(
                    colors: isPressed
                        ? [CompanionTheme.accentFillBottom, CompanionTheme.accentFill]
                        : [CompanionTheme.accentFillTop, CompanionTheme.accentFillBottom],
                    startPoint: .top,
                    endPoint: .bottom
                )
            )
            .overlay(
                shape.inset(by: 1).strokeBorder(
                    LinearGradient(
                        colors: [Color.white.opacity(isPressed ? CompanionOpacity.hoverFill : CompanionOpacity.tintStrong + 0.02), Color.white.opacity(0)],
                        startPoint: .top,
                        endPoint: .center
                    ),
                    lineWidth: 1
                )
            )
            .overlay(shape.strokeBorder(CompanionTheme.accent.opacity(CompanionOpacity.tintStrong), lineWidth: 1))
    }
}
