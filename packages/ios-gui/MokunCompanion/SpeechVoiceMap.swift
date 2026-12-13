import Foundation

/// One entry of the runtime's voice catalog (`speechStatus.voices`, `speech-voices.ts`).
struct SpeechVoice: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let engine: String
    /// The engine's speaker id.
    let sid: Int
    let name: String
    let gender: String
    /// Primary language subtags the voice speaks.
    let languages: [String]
}

/// Which speaker and which language input a chunk is synthesized with. Mirrors the runtime's
/// `speech-voices.ts` / `speech-routing.ts`, so every client speaks a chunk the same way.
enum SpeechVoiceMap {
    /// Supertonic 3's language inputs; anything else is `na`, which has the model infer the language.
    static let supertonicLanguages: Set<String> = [
        "ar", "bg", "cs", "da", "de", "el", "en", "es", "et", "fi", "fr", "hi", "hr", "hu", "id", "it",
        "ja", "ko", "lt", "lv", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "tr", "uk", "vi"
    ]
    static let languageAgnostic = "na"

    /// The default speakers of each engine: Supertonic's first female preset, Kokoro's first Chinese female.
    static let defaultSid: [SpeechEngine: Int] = [.supertonic: 0, .kokoroChinese: 3]

    /// Supertonic's language input for a chunk's `lang` (BCP-47 or already a primary subtag).
    static func supertonicLanguage(_ tag: String) -> String {
        let primary = tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map { $0.lowercased() } ?? ""
        return supertonicLanguages.contains(primary) ? primary : languageAgnostic
    }

    /// The engine that speaks `tag` (BCP-47 or a primary subtag): Kokoro for Chinese, Supertonic for the rest.
    static func engine(forLanguage tag: String) -> SpeechEngine {
        tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).first?.lowercased() == "zh" ? .kokoroChinese : .supertonic
    }

    /// The speaker id for `engine`: the chosen voice when it belongs to that engine, else the engine's default.
    static func sid(for engine: SpeechEngine, voiceId: String?, voices: [SpeechVoice]) -> Int {
        if let voiceId, let voice = voices.first(where: { $0.id == voiceId }), voice.engine == engine.rawValue {
            return voice.sid
        }
        return defaultSid[engine] ?? 0
    }

    /// The pace range the runtime stores (`speechSetPreferences`). @provenance contract
    static let paceRange: ClosedRange<Double> = 0.5...2

    static func pace(_ speed: Double) -> Float { Float(min(max(speed, paceRange.lowerBound), paceRange.upperBound)) }
}

/// What a chunk is spoken with: the voice and speed of the runtime's settings.
struct SpeechPlaybackSettings: Equatable, Sendable {
    var voiceId: String?
    var speed: Double = 1
    var voices: [SpeechVoice] = []
}
