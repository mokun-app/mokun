// AudioLevelMeter.swift
// The level the talk being and the dictation pill draw: a buffer's RMS mapped onto 0…1 on a
// decibel scale, smoothed so the level rises fast and falls slowly, and published at a fixed
// rate instead of once per audio buffer.

import Foundation

public struct AudioLevelMeter: Sendable {
    /// Quietest level shown: room noise sits at or below it.
    public static let floorDecibels: Float = -50
    /// Loudest level shown: normal speech close to the microphone.
    public static let ceilingDecibels: Float = -12
    /// Share of the distance to a louder reading covered per buffer.
    public static let attack: Float = 0.6
    /// Share of the distance to a quieter reading covered per buffer.
    public static let release: Float = 0.12
    /// Publishing interval, seconds (20 Hz).
    public static let publishInterval: TimeInterval = 0.05

    public private(set) var level: Float = 0
    private var lastPublish: TimeInterval?

    public init() {}

    /// Root mean square of one channel's samples.
    public static func rms(_ samples: UnsafeBufferPointer<Float>) -> Float {
        guard !samples.isEmpty else { return 0 }
        var sum: Float = 0
        for sample in samples { sum += sample * sample }
        return (sum / Float(samples.count)).squareRoot()
    }

    /// RMS mapped linearly between the decibel floor and ceiling, clamped to 0…1.
    public static func normalized(rms: Float) -> Float {
        guard rms.isFinite, rms > 0 else { return 0 }
        let decibels = 20 * log10(rms)
        let span = ceilingDecibels - floorDecibels
        return min(1, max(0, (decibels - floorDecibels) / span))
    }

    /// Takes one buffer's RMS; returns the smoothed level when it is time to publish (first call,
    /// then at most every `publishInterval`).
    public mutating func ingest(rms: Float, at time: TimeInterval) -> Float? {
        let target = Self.normalized(rms: rms)
        level += (target - level) * (target > level ? Self.attack : Self.release)
        if let lastPublish, time - lastPublish < Self.publishInterval { return nil }
        lastPublish = time
        return level
    }
}
