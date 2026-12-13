// Services/SpeechVoiceLabel.swift
// How the runtime's voices read in a picker: the engine's voice code plus the language(s) it speaks.

import Foundation

enum SpeechVoiceLabel {
    /// A voice that speaks more languages than this reads as "multilingual".
    /// @provenance design
    private static let multilingualThreshold = 3

    static func text(_ voice: SpeechVoice) -> String {
        "\(voice.name) · \(languages(of: voice))"
    }

    static func languages(of voice: SpeechVoice) -> String {
        if voice.languages.count > multilingualThreshold { return String(localized: "Multilingual") }
        let names = voice.languages.map { Locale.current.localizedString(forLanguageCode: $0) ?? $0 }
        return names.joined(separator: ", ")
    }

    /// The voices that can speak `locale` (a BCP-47 tag); all of them when the language is unknown.
    static func voices(_ voices: [SpeechVoice], speaking locale: String) -> [SpeechVoice] {
        let language = Locale(identifier: locale).language.languageCode?.identifier ?? String(locale.prefix(2))
        let matching = voices.filter { $0.languages.contains(language) }
        return matching.isEmpty ? voices : matching
    }
}

/// The speaking-pace options of the footer and the settings pick.
@MainActor
enum SpeechSpeedOptions {
    /// The speeds offered; the runtime clamps to 0.5...2.
    static let grid: [Double] = SpeechSettingsModel.speeds

    static func label(_ speed: Double) -> String {
        String(localized: "\(speed.formatted(.number.precision(.fractionLength(0...2))))×", comment: "Speech speed multiplier")
    }

    /// The grid, plus the stored speed as its own option when it lies between the steps, so the pick
    /// never shows nothing selected.
    static func options(current: Double) -> [SettingsSegmentOption<Double>] {
        var speeds = grid
        if !speeds.contains(where: { abs($0 - current) < 0.005 }) { speeds = (speeds + [current]).sorted() }
        return speeds.map { SettingsSegmentOption(value: $0, label: label($0)) }
    }

    /// The option the stored speed stands for (the grid step it equals, else itself).
    static func selection(_ speed: Double) -> Double {
        grid.first { abs($0 - speed) < 0.005 } ?? speed
    }
}
