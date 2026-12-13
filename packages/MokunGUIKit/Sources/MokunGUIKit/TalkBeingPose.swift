import Foundation

/// One instant of the being: every number the drawing needs, in design units of the 210-unit orb
/// (the drawing scales them to the orb's size). A pure function of phase, time and level, so the
/// look can be tested without a screen.
struct TalkBeingPose: Equatable {
    struct Ring: Equatable {
        var scale: Double
        var opacity: Double
    }

    struct Bubble: Equatable {
        var scale: Double
        var opacity: Double
        var rise: Double
    }

    /// CSS-style `border-radius` percentages: horizontal TL TR BR BL, then vertical TL TR BR BL.
    var radii: [Double]
    var bodyX = 1.0
    var bodyY = 1.0
    /// A held scale (the interrupted being is smaller and still).
    var held = 1.0
    var tilt = 0.0
    var eyeHeight = 20.0
    var eyeLift = 7.0
    var lookX = 0.0
    var lookY = 0.0
    var blink = 1.0
    var rings = [Ring(scale: 1, opacity: 0), Ring(scale: 1, opacity: 0)]
    var bubbles = [
        Bubble(scale: 1, opacity: 0, rise: 0),
        Bubble(scale: 1, opacity: 0, rise: 0),
        Bubble(scale: 1, opacity: 0, rise: 0)
    ]
    /// 0 = no sheen; `sheenProgress` (0…1) is where the band is on its way across.
    var sheen = 0.0
    var sheenProgress = 0.0

    // Art timing: the ambient loops of the approved design, not UI motion steps.
    static let morphA: [Double] = [48, 52, 55, 45, 50, 46, 54, 50]
    static let morphB: [Double] = [55, 45, 48, 52, 45, 55, 45, 55]
    static let morphC: [Double] = [45, 55, 52, 48, 55, 48, 52, 45]
    static let thoughtPeriod = 2.4
    static let thoughtDelays = [0.0, 0.4, 0.8]
    static let ringDelays = [0.0, 1.2]
    static let sheenPeriod = 2.2

    static func make(phase: TalkBeingPhase, time t: Double, level: Double?, reduceMotion: Bool) -> TalkBeingPose {
        var pose = TalkBeingPose(radii: morphA)
        switch phase {
        case .idle:
            pose.eyeHeight = 20
            pose.eyeLift = 7
        case .listening:
            pose.eyeHeight = 22
            pose.eyeLift = 9
        case .thinking:
            pose.eyeHeight = 16
            pose.eyeLift = 13
        case .speaking:
            pose.eyeHeight = 26
            pose.eyeLift = 7
        case .interrupted:
            pose.eyeHeight = 30
            pose.eyeLift = 6
            pose.held = 0.86
        }
        if reduceMotion {
            // The phase reads through a held pose: thinking looks up-right and keeps its bubbles.
            if phase == .thinking {
                pose.lookX = 7
                pose.lookY = -3
                pose.bubbles = Array(repeating: Bubble(scale: 1, opacity: 1, rise: 0), count: 3)
            }
            return pose
        }
        pose.radii = morph(t, period: phase == .speaking ? 3 : 9)
        if phase != .thinking { pose.blink = blink(t) }
        switch phase {
        case .idle, .listening:
            pose.bodyX = 1 + 0.04 * wave(t, period: 4)
            pose.bodyY = pose.bodyX
        case .thinking:
            pose.tilt = (-6 + 12 * wave(t, period: 3.6)) * .pi / 180
            let u = cycle(t, period: 3.6)
            let swing = sample(u, [(0, 0), (0.45, 1), (0.55, 1), (1, 0)])
            pose.lookX = -7 + 14 * swing
            pose.lookY = -3 * swing
            pose.sheen = 1
            pose.sheenProgress = cycle(t, period: sheenPeriod)
            pose.bubbles = (0..<3).map { thought(t, delay: thoughtDelays[$0]) }
        case .speaking:
            applyVoice(to: &pose, time: t, level: level)
        case .interrupted:
            break
        }
        if phase == .listening || phase == .interrupted {
            pose.rings = ringDelays.map { ring(t, delay: $0) }
        }
        return pose
    }

    private static func applyVoice(to pose: inout TalkBeingPose, time t: Double, level: Double?) {
        if let level {
            let l = min(1, max(0, level))
            let alternate = 0.02 * l * sin(t * 7)
            pose.bodyX = 1 + 0.10 * l + alternate
            pose.bodyY = 1 + 0.06 * l - alternate
            return
        }
        let u = cycle(t, period: 0.9)
        pose.bodyX = sample(u, [(0, 1), (0.2, 1.08), (0.45, 1.02), (0.7, 1.1), (1, 1)])
        pose.bodyY = sample(u, [(0, 1), (0.2, 1.02), (0.45, 1.07), (0.7, 1.04), (1, 1)])
    }

    // MARK: Keyframes

    static func easeInOut(_ x: Double) -> Double { x * x * (3 - 2 * x) }

    static func easeOut(_ x: Double) -> Double { 1 - (1 - x) * (1 - x) }

    /// Position in a looping animation, 0…1, for a clock that started `delay` seconds late.
    static func cycle(_ t: Double, period: Double, delay: Double = 0) -> Double {
        let u = (t - delay).truncatingRemainder(dividingBy: period) / period
        return u < 0 ? u + 1 : u
    }

    /// A value read off keyframes, eased between each pair like CSS `ease-in-out`.
    static func sample(_ u: Double, _ stops: [(Double, Double)]) -> Double {
        guard let first = stops.first, let last = stops.last else { return 0 }
        if u <= first.0 { return first.1 }
        for index in 1..<stops.count where u <= stops[index].0 {
            let (a, b) = (stops[index - 1], stops[index])
            let span = b.0 - a.0
            let f = span > 0 ? easeInOut((u - a.0) / span) : 1
            return a.1 + (b.1 - a.1) * f
        }
        return last.1
    }

    /// 0 → 1 → 0 once per period.
    static func wave(_ t: Double, period: Double) -> Double {
        sample(cycle(t, period: period), [(0, 0), (0.5, 1), (1, 0)])
    }

    static func morph(_ t: Double, period: Double) -> [Double] {
        let u = cycle(t, period: period)
        let stops: [(Double, [Double])] = [(0, morphA), (1.0 / 3, morphB), (2.0 / 3, morphC), (1, morphA)]
        return morphA.indices.map { i in sample(u, stops.map { ($0.0, $0.1[i]) }) }
    }

    /// Eyes close briefly every five seconds.
    static func blink(_ t: Double) -> Double {
        sample(cycle(t, period: 5), [(0, 1), (0.92, 1), (0.95, 0.1), (1, 1)])
    }

    static func ring(_ t: Double, delay: Double) -> Ring {
        let u = easeOut(cycle(t, period: thoughtPeriod, delay: delay))
        return Ring(scale: 0.9 + 0.6 * u, opacity: 0.5 * (1 - u))
    }

    static func thought(_ t: Double, delay: Double) -> Bubble {
        let u = cycle(t, period: thoughtPeriod, delay: delay)
        let grow = sample(u, [(0, 0.3), (0.25, 1), (0.7, 1), (1, 1.1)])
        let fade = sample(u, [(0, 0), (0.25, 1), (0.7, 1), (1, 0)])
        return Bubble(scale: grow, opacity: fade, rise: sample(u, [(0, 0), (0.7, 0), (1, -6)]))
    }

    // MARK: Blending

    /// The pose `amount` of the way from `self` to `other` (phase changes settle instead of jumping).
    func mixed(with other: TalkBeingPose, _ amount: Double) -> TalkBeingPose {
        func mix(_ a: Double, _ b: Double) -> Double { a + (b - a) * amount }
        var out = other
        out.radii = zip(radii, other.radii).map { mix($0, $1) }
        out.bodyX = mix(bodyX, other.bodyX)
        out.bodyY = mix(bodyY, other.bodyY)
        out.held = mix(held, other.held)
        out.tilt = mix(tilt, other.tilt)
        out.eyeHeight = mix(eyeHeight, other.eyeHeight)
        out.eyeLift = mix(eyeLift, other.eyeLift)
        out.lookX = mix(lookX, other.lookX)
        out.lookY = mix(lookY, other.lookY)
        out.blink = mix(blink, other.blink)
        out.rings = zip(rings, other.rings).map { Ring(scale: mix($0.scale, $1.scale), opacity: mix($0.opacity, $1.opacity)) }
        out.bubbles = zip(bubbles, other.bubbles).map {
            Bubble(scale: mix($0.scale, $1.scale), opacity: mix($0.opacity, $1.opacity), rise: mix($0.rise, $1.rise))
        }
        out.sheen = mix(sheen, other.sheen)
        out.sheenProgress = other.sheenProgress
        return out
    }
}

/// Carries what a single frame cannot know: the previous pose to settle from after a phase change,
/// and the audio level smoothed so the shape follows the voice without flicker.
final class TalkBeingDynamics {
    /// Mirrors the `standard` step of `contracts/motion.json`.
    static let settleSeconds = 0.18
    private static let attackSeconds = 0.04
    private static let releaseSeconds = 0.12

    private var phase: TalkBeingPhase?
    private var settleFrom: TalkBeingPose?
    private var switchedAt = 0.0
    private var latest: TalkBeingPose?
    private var smoothed = 0.0
    private var lastTime: Double?

    func pose(phase: TalkBeingPhase, time t: Double, level: Double?, reduceMotion: Bool) -> TalkBeingPose {
        guard !reduceMotion else {
            // A held pose has no clock to settle on.
            settleFrom = nil
            self.phase = phase
            return TalkBeingPose.make(phase: phase, time: t, level: nil, reduceMotion: true)
        }
        let dt = lastTime.map { max(0, t - $0) } ?? 0
        lastTime = t
        let target = level.map { min(1, max(0, $0)) } ?? 0
        let tau = target > smoothed ? Self.attackSeconds : Self.releaseSeconds
        smoothed += (target - smoothed) * (1 - exp(-dt / tau))
        let fresh = TalkBeingPose.make(
            phase: phase, time: t, level: level == nil ? nil : smoothed, reduceMotion: reduceMotion
        )
        if let previous = self.phase, previous != phase {
            settleFrom = latest
            switchedAt = t
        }
        self.phase = phase
        var out = fresh
        if let from = settleFrom {
            let f = (t - switchedAt) / Self.settleSeconds
            if f >= 1 {
                settleFrom = nil
            } else {
                out = from.mixed(with: fresh, TalkBeingPose.easeInOut(max(0, f)))
            }
        }
        latest = out
        return out
    }
}
