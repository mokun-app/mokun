// Views/Chat/CompanionPetBehavior.swift
// Pure behavior for the optional desk pet (Settings → Appearance → Desk Pet).
//
// The runtime owns the mood (`agent/presentation/companion-mood.ts`, wire key
// `companionMood`). This file only adds client animation timing on top of it:
// a short celebration when a busy run settles, dozing off after a quiet spell,
// and a squish when the user pets the cup. `CompanionPetMotion` turns that into
// per-frame drawing parameters so `CompanionPetView` stays a dumb renderer.

import Foundation

enum CompanionPetMood: String, Equatable, Sendable {
    case idle, thinking, working, writing, waiting, failed

    /// `@AppStorage` mirror of `AppSettings.companionPetEnabled`.

    /// Unknown or missing wire values (older runtime) rest instead of guessing.
    init(wire: String?) {
        self = wire.flatMap(Self.init(rawValue:)) ?? .idle
    }

    var isBusy: Bool { self == .thinking || self == .working || self == .writing }
}

enum CompanionPetPose: Equatable, Sendable {
    case idle, thinking, working, writing, waiting, failed, celebrating, sleeping

    var accessibilityDescription: String {
        switch self {
        case .idle: String(localized: "Relaxing")
        case .thinking: String(localized: "Thinking")
        case .working: String(localized: "Working")
        case .writing: String(localized: "Writing")
        case .waiting: String(localized: "Needs your input")
        case .failed: String(localized: "Something went wrong")
        case .celebrating: String(localized: "All done")
        case .sleeping: String(localized: "Napping")
        }
    }
}

struct CompanionPetBehavior: Equatable, Sendable {
    static let celebrationDuration: TimeInterval = 2.4
    static let sleepAfter: TimeInterval = 180
    static let patDuration: TimeInterval = 0.9

    private(set) var mood: CompanionPetMood
    private(set) var moodSince: Date
    private(set) var celebrateUntil: Date?
    private(set) var lastPat: Date?

    init(mood: CompanionPetMood = .idle, now: Date = Date()) {
        self.mood = mood
        self.moodSince = now
    }

    mutating func observe(_ next: CompanionPetMood, at now: Date) {
        guard next != mood else { return }
        // Only a busy run that settles cleanly earns a celebration; a failure or
        // a question for the user never does, and new work cancels it.
        celebrateUntil = mood.isBusy && next == .idle ? now.addingTimeInterval(Self.celebrationDuration) : nil
        mood = next
        moodSince = now
    }

    /// Petting also wakes a napping cup.
    mutating func pat(at now: Date) {
        lastPat = now
        if mood == .idle { moodSince = now }
    }

    func pose(at now: Date) -> CompanionPetPose {
        if let until = celebrateUntil, now < until { return .celebrating }
        switch mood {
        case .idle: return now.timeIntervalSince(moodSince) >= Self.sleepAfter ? .sleeping : .idle
        case .thinking: return .thinking
        case .working: return .working
        case .writing: return .writing
        case .waiting: return .waiting
        case .failed: return .failed
        }
    }

    /// 0…1 progress of the current pat squish, nil when not being petted.
    func patProgress(at now: Date) -> Double? {
        guard let lastPat else { return nil }
        let age = now.timeIntervalSince(lastPat)
        guard age >= 0, age < Self.patDuration else { return nil }
        return age / Self.patDuration
    }

    /// Seconds into the current celebration (for the jump + heart arc).
    func celebrationAge(at now: Date) -> Double {
        guard let until = celebrateUntil else { return 0 }
        return max(0, Self.celebrationDuration - until.timeIntervalSince(now))
    }
}

/// Per-frame drawing parameters in the pet's 64×64 design space.
struct CompanionPetMotion: Equatable, Sendable {
    enum Eyes: Equatable, Sendable { case chevron, blink, closed, cross, happy }
    enum Bubble: Equatable, Sendable { case none, dots, question, zzz, heart, sweat }

    var offsetX: Double = 0
    var offsetY: Double = 0
    var tiltDegrees: Double = 0
    var squashY: Double = 1
    var eyes: Eyes = .chevron
    var eyeLift: Double = 0
    var cursorVisible = true
    var steamRate: Double = 0.35
    var steamOpacity: Double = 1
    var steamMuted = false
    var sparks = false
    var bubble: Bubble = .none
    /// 0…1 animation phase of the bubble (heart rise, z drift, drop slide…).
    var bubblePhase: Double = 0
    /// Small hearts bursting from a pat, 0…1 progress; nil when not petted.
    var patHearts: Double?

    /// `time` is a free-running clock in seconds; `reduceMotion` freezes every
    /// loop at a readable resting frame but keeps the mood's face and bubble.
    static func frame(
        pose: CompanionPetPose,
        time: Double,
        celebrationAge: Double = 0,
        patProgress: Double? = nil,
        reduceMotion: Bool = false
    ) -> CompanionPetMotion {
        let t = reduceMotion ? 0 : time
        var m = CompanionPetMotion()
        m.eyes = blinks(at: t) && !reduceMotion ? .blink : .chevron
        m.cursorVisible = reduceMotion || wave(t, period: 1.1) > 0

        switch pose {
        case .idle:
            m.squashY = 1 + 0.025 * wave(t, period: 2.6)
        case .thinking:
            m.tiltDegrees = 5 * wave(t, period: 2.2)
            m.eyeLift = -1
            m.steamRate = 0.6
            m.bubble = .dots
            m.bubblePhase = fraction(t / 1.2)
        case .working:
            m.offsetY = -3.5 * abs(wave(t, period: 0.9))
            m.squashY = 1 + 0.035 * wave(t, period: 0.45)
            m.cursorVisible = reduceMotion || wave(t, period: 0.4) > 0
            m.steamRate = 0.9
        case .writing:
            m.offsetX = 1.2 * wave(t, period: 0.5)
            m.tiltDegrees = 2 * wave(t, period: 0.5)
            m.cursorVisible = reduceMotion || wave(t, period: 0.3) > 0
            m.steamRate = 0.7
            m.sparks = !reduceMotion
        case .waiting:
            m.offsetY = -2 * abs(wave(t, period: 1.8))
            m.steamRate = 0.4
            m.bubble = .question
            m.bubblePhase = fraction(t / 1.6)
        case .failed:
            m.tiltDegrees = 7
            m.squashY = 0.96
            m.eyes = .cross
            m.cursorVisible = false
            m.steamRate = 0.25
            m.steamMuted = true
            m.bubble = .sweat
            m.bubblePhase = fraction(t / 2.4)
        case .sleeping:
            m.squashY = 1 + 0.03 * wave(t, period: 4)
            m.eyes = .closed
            m.cursorVisible = false
            m.steamOpacity = 0
            m.bubble = .zzz
            m.bubblePhase = fraction(t / 3)
        case .celebrating:
            let age = reduceMotion ? CompanionPetBehavior.celebrationDuration / 2 : celebrationAge
            m.offsetY = age < 0.6 ? -8 * sin(.pi * age / 0.6) : -2 * abs(sin(.pi * (age - 0.6) / 0.45))
            m.eyes = .happy
            m.steamRate = 0.8
            m.bubble = .heart
            m.bubblePhase = min(1, age / CompanionPetBehavior.celebrationDuration)
        }

        if let patProgress {
            m.eyes = .happy
            m.patHearts = patProgress
            if !reduceMotion {
                // Quick squash, then a small springy rebound.
                m.squashY *= 1 - 0.12 * sin(.pi * min(1, patProgress * 2.5)) * (1 - patProgress)
            }
        }
        return m
    }

    /// −1…1 sine with the given period in seconds.
    static func wave(_ t: Double, period: Double) -> Double {
        sin(2 * .pi * t / period)
    }

    static func fraction(_ value: Double) -> Double {
        value - value.rounded(.down)
    }

    /// A 0.14 s blink every 4.2 s.
    static func blinks(at t: Double) -> Bool {
        t.truncatingRemainder(dividingBy: 4.2) > 4.06
    }
}
