// Services/DictationLevelMeter.swift
// The microphone level the dictation pill draws: a buffer's RMS mapped onto
// 0…1 on a decibel scale, smoothed so the bars rise fast and fall slowly, and
// published at a fixed rate instead of once per audio buffer.

import Foundation

struct DictationLevelMeter {
    /// Quietest level shown: room noise sits at or below it.
    static let floorDecibels: Float = -50
    /// Loudest level shown: normal speech close to the microphone.
    static let ceilingDecibels: Float = -12
    /// Share of the distance to a louder reading covered per buffer.
    static let attack: Float = 0.6
    /// Share of the distance to a quieter reading covered per buffer.
    static let release: Float = 0.12
    /// Publishing interval, seconds (20 Hz).
    static let publishInterval: TimeInterval = 0.05

    private(set) var level: Float = 0
    private var lastPublish: TimeInterval?

    /// Root mean square of one channel's samples.
    static func rms(_ samples: UnsafeBufferPointer<Float>) -> Float {
        guard !samples.isEmpty else { return 0 }
        var sum: Float = 0
        for sample in samples { sum += sample * sample }
        return (sum / Float(samples.count)).squareRoot()
    }

    /// RMS mapped linearly between the decibel floor and ceiling, clamped to 0…1.
    static func normalized(rms: Float) -> Float {
        guard rms.isFinite, rms > 0 else { return 0 }
        let decibels = 20 * log10(rms)
        let span = ceilingDecibels - floorDecibels
        return min(1, max(0, (decibels - floorDecibels) / span))
    }

    /// Takes one buffer's RMS; returns the smoothed level when it is time to
    /// publish (first call, then at most every `publishInterval`).
    mutating func ingest(rms: Float, at time: TimeInterval) -> Float? {
        let target = Self.normalized(rms: rms)
        level += (target - level) * (target > level ? Self.attack : Self.release)
        if let lastPublish, time - lastPublish < Self.publishInterval { return nil }
        lastPublish = time
        return level
    }
}
