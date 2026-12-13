import Foundation
import SherpaOnnx

/// Mono PCM from the local engine, ready for the player.
struct SpeechPCM: Sendable {
    let samples: [Float]
    let sampleRate: Int
}

struct SpeechSynthesisRequest: Sendable {
    let engine: SpeechEngine
    let text: String
    /// Supertonic's language input (`SpeechVoiceMap.supertonicLanguage`); Kokoro ignores it.
    let language: String
    let sid: Int
}

/// Lets the caller stop a synthesis that already runs: the engine asks between its internal steps.
final class SpeechCancelFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var value = false

    var isCancelled: Bool {
        lock.lock(); defer { lock.unlock() }
        return value
    }

    func cancel() {
        lock.lock(); value = true; lock.unlock()
    }
}

enum SpeechLocalEngineError: Error, Equatable {
    case loadFailed(SpeechEngine)
    case modelFilesMissing(SpeechEngine)
    case silent
}

/// On-device synthesis with sherpa-onnx: one lazily created engine per model, all native work on one
/// serial queue off the main thread. Configured like the runtime's `sherpa-native.ts`.
final class SpeechLocalEngine: @unchecked Sendable {
    /// Supertonic denoising steps: the speed / quality middle the sherpa tests use.
    /// @provenance external
    private static let supertonicSteps = 5
    /// Kokoro's pause between sentences, as in the sherpa Chinese + English example.
    /// @provenance external
    private static let kokoroSilenceScale: Float = 0.2

    private let queue = DispatchQueue(label: "app.mokun.companion.speech-synthesis", qos: .userInitiated)
    /// Touched only on `queue`.
    private var loaded: [SpeechEngine: SherpaOnnxOfflineTtsWrapper] = [:]

    /// Half the cores so the rest of the app keeps its own, at most four.
    static func threads(cores: Int = ProcessInfo.processInfo.activeProcessorCount) -> Int {
        max(1, min(4, cores / 2))
    }

    /// Loads the engine ahead of its first request (no synthesis).
    func prewarm(_ engine: SpeechEngine, folder: URL) async throws {
        try await onQueue { _ = try self.wrapper(for: engine, folder: folder) }
    }

    func synthesize(_ request: SpeechSynthesisRequest, folder: URL, cancel: SpeechCancelFlag) async throws -> SpeechPCM {
        try await onQueue {
            if cancel.isCancelled { throw CancellationError() }
            let tts = try self.wrapper(for: request.engine, folder: folder)
            var config = SherpaOnnxGenerationConfigSwift()
            config.sid = request.sid
            config.speed = 1
            switch request.engine {
            case .supertonic:
                config.numSteps = Self.supertonicSteps
                config.extra = ["lang": request.language]
            case .kokoroChinese:
                config.silenceScale = Self.kokoroSilenceScale
            }
            let audio = tts.generateWithConfig(
                text: request.text, config: config,
                callback: { _, _, _, arg in
                    Unmanaged<SpeechCancelFlag>.fromOpaque(arg!).takeUnretainedValue().isCancelled ? 0 : 1
                },
                arg: Unmanaged.passUnretained(cancel).toOpaque())
            if cancel.isCancelled { throw CancellationError() }
            let samples = audio.samples
            guard !samples.isEmpty, audio.sampleRate > 0 else { throw SpeechLocalEngineError.silent }
            return SpeechPCM(samples: samples, sampleRate: Int(audio.sampleRate))
        }
    }

    /// Drops the loaded engines (memory) once nothing runs; the next request loads them again.
    func unload() {
        queue.async { self.loaded.removeAll() }
    }

    private func onQueue<T: Sendable>(_ work: @escaping @Sendable () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { continuation in
            queue.async { continuation.resume(with: Result { try work() }) }
        }
    }

    /// Runs on `queue`.
    private func wrapper(for engine: SpeechEngine, folder: URL) throws -> SherpaOnnxOfflineTtsWrapper {
        if let existing = loaded[engine] { return existing }
        guard let created = Self.create(engine, folder: folder) else { throw SpeechLocalEngineError.loadFailed(engine) }
        loaded[engine] = created
        return created
    }

    private static func create(_ engine: SpeechEngine, folder: URL) -> SherpaOnnxOfflineTtsWrapper? {
        func path(_ name: String) -> String { folder.appendingPathComponent(name).path }
        let threads = threads()
        let wrapper: SherpaOnnxOfflineTtsWrapper
        switch engine {
        case .supertonic:
            let model = sherpaOnnxOfflineTtsSupertonicModelConfig(
                durationPredictor: path("duration_predictor.int8.onnx"), textEncoder: path("text_encoder.int8.onnx"),
                vectorEstimator: path("vector_estimator.int8.onnx"), vocoder: path("vocoder.int8.onnx"),
                ttsJson: path("tts.json"), unicodeIndexer: path("unicode_indexer.bin"), voiceStyle: path("voice.bin"))
            var config = sherpaOnnxOfflineTtsConfig(
                model: sherpaOnnxOfflineTtsModelConfig(numThreads: threads, supertonic: model), maxNumSentences: 1)
            wrapper = SherpaOnnxOfflineTtsWrapper(config: &config)
        case .kokoroChinese:
            let modelName = SpeechEngineFiles.kokoroModels.first {
                FileManager.default.fileExists(atPath: path($0))
            } ?? SpeechEngineFiles.kokoroModels[0]
            let kokoro = sherpaOnnxOfflineTtsKokoroModelConfig(
                model: path(modelName), voices: path("voices.bin"), tokens: path("tokens.txt"),
                lexicon: [path("lexicon-us-en.txt"), path("lexicon-zh.txt")].joined(separator: ","))
            let rules = SpeechEngineFiles.kokoroRuleFsts.map(path)
                .filter { FileManager.default.fileExists(atPath: $0) }.joined(separator: ",")
            var config = sherpaOnnxOfflineTtsConfig(
                model: sherpaOnnxOfflineTtsModelConfig(kokoro: kokoro, numThreads: threads),
                ruleFsts: rules, maxNumSentences: 1)
            wrapper = SherpaOnnxOfflineTtsWrapper(config: &config)
        }
        return wrapper.tts == nil ? nil : wrapper
    }
}
