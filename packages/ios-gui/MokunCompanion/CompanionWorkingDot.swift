import SwiftUI

/// The mark of something that is working: a calm dot that breathes, so a long run reads as quiet. The
/// sidebar's chat mark is the lighter grey one on the slow breath; a running rail row passes the accent
/// tint and the quicker one. It stands still under Reduce Motion. Attention marks (approval, question,
/// failure) keep their own look.
struct CompanionWorkingDot: View {
    /// One breath, in and out. @provenance design
    static let breathCycle: TimeInterval = 4
    /// One breath of a running rail row, quicker because the row is live work. @provenance design
    static let railBreathCycle: TimeInterval = 1.8
    /// The dot at its softest end of the breath is this much smaller than at its fullest. @provenance design
    static let softestScale: CGFloat = 0.88

    var tint: Color = CompanionTheme.inkMuted
    var diameter: CGFloat = CompanionIconSize.statusDot
    var cycle: TimeInterval = CompanionWorkingDot.breathCycle
    var label: String = String(localized: "Running")

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var fuller = false

    /// Whether the dot moves at all.
    static func animates(reduceMotion: Bool) -> Bool { !reduceMotion }

    /// Seconds until the next breath starts on the wall clock, so working chats in one list move in step.
    static func lockDelay(at date: Date = Date(), cycle: TimeInterval = breathCycle) -> TimeInterval {
        let into = date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: cycle)
        return into == 0 ? 0 : cycle - into
    }

    /// The dot at rest or held is at its fuller end.
    static func opacity(fuller: Bool) -> Double { fuller ? CompanionOpacity.dimmed : CompanionOpacity.faint }
    static func scale(fuller: Bool) -> CGFloat { fuller ? 1 : softestScale }

    private var animates: Bool { Self.animates(reduceMotion: reduceMotion) }

    var body: some View {
        let full = animates ? fuller : true
        Circle()
            .fill(tint.opacity(Self.opacity(fuller: full)))
            .scaleEffect(Self.scale(fuller: full))
            .frame(width: diameter, height: diameter)
            .task(id: animates) { await breathe() }
            .accessibilityLabel(label)
    }

    private func breathe() async {
        var reset = Transaction()
        reset.disablesAnimations = true
        withTransaction(reset) { fuller = false }
        guard animates else { return }
        try? await Task.sleep(for: .seconds(Self.lockDelay(cycle: cycle)), tolerance: .zero)
        guard !Task.isCancelled else { return }
        withAnimation(.easeInOut(duration: cycle / 2).repeatForever(autoreverses: true)) { fuller = true }
    }
}
