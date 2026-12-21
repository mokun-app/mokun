import SwiftUI

/// A piece that arrives: waits `inDelay`, then rises from `drop` below, out of blur and out of nothing.
struct SlideEnter: ViewModifier {
    @State private var arrived: Bool

    init(animated: Bool) { _arrived = State(initialValue: !animated) }

    func body(content: Content) -> some View {
        content
            .opacity(arrived ? 1 : 0)
            .offset(y: arrived ? 0 : SlideMotionTokens.drop)
            .blur(radius: arrived ? 0 : SlideMotionTokens.inBlur)
            .onAppear {
                guard !arrived else { return }
                withAnimation(SlideMotionTokens.inCurve.animation(duration: SlideMotionTokens.inDuration)
                    .delay(SlideMotionTokens.inDelay)) { arrived = true }
            }
    }
}

/// A piece that leaves from where it stood: lifts, blurs and fades. `from` is how far the piece had arrived
/// when it was replaced (1 = at rest), so a piece that never finished arriving does not jump to full.
struct SlideLeave: ViewModifier {
    var from: Double = 1
    @State private var gone = false

    func body(content: Content) -> some View {
        content
            .opacity(gone ? 0 : from)
            .offset(y: gone ? -SlideMotionTokens.lift : SlideMotionTokens.drop * (1 - from))
            .blur(radius: gone ? SlideMotionTokens.outBlur : SlideMotionTokens.inBlur * (1 - from))
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .onAppear {
                withAnimation(SlideMotionTokens.outCurve.animation(duration: SlideMotionTokens.outDuration)) { gone = true }
            }
    }
}
