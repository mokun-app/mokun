import Foundation
import SherpaOnnxC

/// A model folder's files, by the role each has in the engine. A file left out is an empty path.
public enum OfflineVoiceModel {
    case supertonic(
        durationPredictor: String, textEncoder: String, vectorEstimator: String, vocoder: String,
        ttsJson: String, unicodeIndexer: String, voiceStyle: String)
    case kokoro(model: String, voices: String, tokens: String, lexicon: String, ruleFsts: String)
}

public struct OfflineVoiceOptions {
    public var speaker = 0
    /// Denoising steps; only Supertonic reads them.
    public var steps = 5
    /// Length of the pauses between sentences, as a share of the model's own.
    public var silenceScale: Float = 0.2
    /// Supertonic's language input.
    public var language: String?

    public init() {}
}

/// One loaded speech model. Not safe to use from two threads at once.
public final class OfflineVoice {
    private let handle: OpaquePointer

    /// Nil when the engine cannot load the files.
    public init?(model: OfflineVoiceModel, threads: Int) {
        let strings = CStrings()
        // Zeroed fields stand for the engine's own defaults.
        var config = SherpaOnnxOfflineTtsConfig()
        config.max_num_sentences = 1
        config.model.num_threads = Int32(threads)
        switch model {
        case let .supertonic(
            durationPredictor, textEncoder, vectorEstimator, vocoder, ttsJson, unicodeIndexer, voiceStyle):
            config.model.supertonic = SherpaOnnxOfflineTtsSupertonicModelConfig(
                duration_predictor: strings.pointer(durationPredictor),
                text_encoder: strings.pointer(textEncoder),
                vector_estimator: strings.pointer(vectorEstimator),
                vocoder: strings.pointer(vocoder),
                tts_json: strings.pointer(ttsJson),
                unicode_indexer: strings.pointer(unicodeIndexer),
                voice_style: strings.pointer(voiceStyle))
        case let .kokoro(model, voices, tokens, lexicon, ruleFsts):
            config.model.kokoro.model = strings.pointer(model)
            config.model.kokoro.voices = strings.pointer(voices)
            config.model.kokoro.tokens = strings.pointer(tokens)
            config.model.kokoro.lexicon = strings.pointer(lexicon)
            config.rule_fsts = strings.pointer(ruleFsts)
        }
        let created = withExtendedLifetime(strings) { SherpaOnnxCreateOfflineTts(&config) }
        guard let created else { return nil }
        handle = created
    }

    deinit { SherpaOnnxDestroyOfflineTts(handle) }

    /// Mono samples in -1...1 with their rate; no samples when the engine produced none. `isCancelled` is asked
    /// between the engine's internal steps and ends the synthesis early.
    public func generate(
        _ text: String, options: OfflineVoiceOptions, isCancelled: @escaping () -> Bool
    ) -> (samples: [Float], sampleRate: Int) {
        let strings = CStrings()
        var config = SherpaOnnxGenerationConfig()
        config.silence_scale = options.silenceScale
        config.speed = 1
        config.sid = Int32(options.speaker)
        config.num_steps = Int32(options.steps)
        config.reference_text = strings.pointer("")
        config.extra = strings.pointer(Self.extra(language: options.language))
        let question = CancelQuestion(isCancelled)
        let audio = withExtendedLifetime((strings, question)) {
            SherpaOnnxOfflineTtsGenerateWithConfig(
                handle, strings.pointer(text), &config,
                { _, _, _, question in
                    Unmanaged<CancelQuestion>.fromOpaque(question!).takeUnretainedValue().ask() ? 0 : 1
                },
                Unmanaged.passUnretained(question).toOpaque())
        }
        guard let audio else { return ([], 0) }
        defer { SherpaOnnxDestroyOfflineTtsGeneratedAudio(audio) }
        let samples = Array(UnsafeBufferPointer(start: audio.pointee.samples, count: Int(audio.pointee.n)))
        return (samples, Int(audio.pointee.sample_rate))
    }

    /// The engine takes model-specific inputs as a JSON object.
    private static func extra(language: String?) -> String {
        guard let language, let data = try? JSONEncoder().encode(["lang": language]) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }
}

/// C copies of strings that live as long as this object.
private final class CStrings {
    private var copies: [UnsafeMutablePointer<CChar>] = []

    func pointer(_ text: String) -> UnsafePointer<CChar>? {
        guard let copy = strdup(text) else { return nil }
        copies.append(copy)
        return UnsafePointer(copy)
    }

    deinit { copies.forEach { free($0) } }
}

/// Carries the question through the C callback's untyped argument.
private final class CancelQuestion {
    let ask: () -> Bool
    init(_ ask: @escaping () -> Bool) { self.ask = ask }
}
