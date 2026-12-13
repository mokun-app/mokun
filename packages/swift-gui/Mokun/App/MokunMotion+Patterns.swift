import SwiftUI

// The shared motion patterns of `contracts/motion.json`: press, appear, swap, alive, and the send
// moment's arrival. Expand / collapse is `RailReveal` (TurnRailRows.swift). A call site names a
// pattern; it never passes a duration, curve or distance. Reduce Motion: no movement, scale or
// breathing — a fade stays (a cross-fade is not motion), the springs drop out.

extension MokunMotion {
    /// The contract's appear and swap step (`quick`) as a plain fade. Unlike `quick` it survives Reduce
    /// Motion, because an opacity change is the one thing those patterns keep.
    static var fadeStep: Animation {
        let bezier = MokunMotionTokens.quickCurve
        return .timingCurve(bezier.x1, bezier.y1, bezier.x2, bezier.y2, duration: MokunMotionTokens.quickDuration)
    }
}

/// The decisions behind the patterns, free of views so they can be tested.
enum MokunMotionPattern {
    static func pressScale(isPressed: Bool, reduceMotion: Bool) -> CGFloat {
        isPressed && !reduceMotion ? MokunMotionTokens.pressScale : 1
    }

    static func appearRise(reduceMotion: Bool) -> CGFloat {
        reduceMotion ? 0 : MokunMotionTokens.appearRise
    }

    /// How long a message still counts as just sent: its row arrives; a row restored from history does not replay it. @provenance design
    static let freshArrivalWindow: TimeInterval = 3

    static func isFreshArrival(createdAt: Date, now: Date = Date()) -> Bool {
        let age = now.timeIntervalSince(createdAt)
        return age >= -freshArrivalWindow && age <= freshArrivalWindow
    }

    /// Half the contract's breath period and the opacity it dips to; nil when nothing may breathe.
    static func aliveBreath(reduceMotion: Bool) -> (halfPeriod: TimeInterval, minOpacity: Double)? {
        reduceMotion ? nil : (MokunMotionTokens.aliveBreathPeriod / 2, MokunMotionTokens.aliveMinOpacity)
    }
}

// MARK: - Press

private struct MokunPressScale: ViewModifier {
    let isPressed: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .scaleEffect(MokunMotionPattern.pressScale(isPressed: isPressed, reduceMotion: reduceMotion))
            .animation(MokunMotion.press, value: isPressed)
    }
}

/// A plain button that presses like every shared control: it keeps its label and dims a little.
struct MokunPressableButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(configuration.isPressed ? MokunOpacity.strong : 1)
            .mokunPressScale(configuration.isPressed)
    }
}

extension ButtonStyle where Self == MokunPressableButtonStyle {
    static var mokunPressable: MokunPressableButtonStyle { MokunPressableButtonStyle() }
}

extension View {
    /// Shrinks to the contract's press scale and springs back. Only the shared button styles call this.
    func mokunPressScale(_ isPressed: Bool) -> some View { modifier(MokunPressScale(isPressed: isPressed)) }
}

// MARK: - Appear

/// An element entering a quiet surface: fades in while rising `appearRise`. It leaves by fading only.
struct MokunAppearTransition: Transition {
    func body(content: Content, phase: TransitionPhase) -> some View {
        content
            .opacity(phase.isIdentity ? 1 : 0)
            .offset(y: phase == .willAppear ? MokunMotionPattern.appearRise(reduceMotion: !MokunMotion.isEnabled) : 0)
    }
}

extension AnyTransition {
    /// The entrance of a row on a quiet surface; it carries its own animation, so the container's layout stays still.
    @MainActor static var mokunAppear: AnyTransition {
        AnyTransition(MokunAppearTransition().animation(MokunMotion.fadeStep))
    }
}

// MARK: - Send

private struct MokunArrival: ViewModifier {
    @State private var arrived: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(fresh: Bool) { _arrived = State(initialValue: !fresh) }

    func body(content: Content) -> some View {
        content
            .opacity(arrived ? 1 : 0)
            .offset(y: arrived ? 0 : MokunMotionPattern.appearRise(reduceMotion: reduceMotion))
            .onAppear {
                guard !arrived else { return }
                withAnimation(reduceMotion ? MokunMotion.fadeStep : MokunMotion.send) { arrived = true }
            }
    }
}

extension View {
    /// The row of a message just sent: it settles in with the `send` spring. A row that is not `fresh` (history) is plain.
    func mokunArrival(fresh: Bool) -> some View { modifier(MokunArrival(fresh: fresh)) }
}

// MARK: - Swap

extension View {
    /// Content replaced in place (a glyph, a status word) cross-fades over the swap step, without moving.
    func mokunSwap<Value: Equatable>(on value: Value) -> some View {
        contentTransition(.opacity).animation(MokunMotion.fadeStep, value: value)
    }
}

// MARK: - Alive

private struct MokunAlive: ViewModifier {
    let active: Bool
    @State private var dimmed = false

    func body(content: Content) -> some View {
        let breath = active ? MokunMotionPattern.aliveBreath(reduceMotion: !MokunMotion.isEnabled) : nil
        content
            .opacity(breath != nil && dimmed ? (breath?.minOpacity ?? 1) : 1)
            .task(id: breath != nil) {
                var reset = Transaction()
                reset.disablesAnimations = true
                withTransaction(reset) { dimmed = false }
                guard breath != nil, let animation = MokunMotion.aliveBreath else { return }
                withAnimation(animation) { dimmed = true }
            }
    }
}

extension View {
    /// The slow breathing of a live indicator while `active`; still under Reduce Motion.
    func mokunAlive(active: Bool = true) -> some View { modifier(MokunAlive(active: active)) }
}
