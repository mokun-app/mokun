import AVFoundation
import MokunGUIKit
import Foundation
import Speech

private final class SendableAudioPCMBuffer: @unchecked Sendable {
    let value: AVAudioPCMBuffer
    init(_ value: AVAudioPCMBuffer) { self.value = value }
}

/// Audio-thread half of recognition. The input tap runs on the render thread, so nothing here is
/// main-actor isolated. After setup only the render thread touches `converter` and `meter`.
final class TalkInputFeeder: @unchecked Sendable {
    private let converter: AVAudioConverter?
    private let targetFormat: AVAudioFormat
    private let continuation: AsyncStream<AnalyzerInput>.Continuation
    private var meter = AudioLevelMeter()
    /// While muted the microphone feeds nothing (the mute button).
    nonisolated(unsafe) var isMuted = false
    /// Until this system uptime the microphone feeds nothing either: it carries talk mode's own
    /// answer (no echo cancellation). Closing the input, not filtering results, keeps a late result
    /// for that audio from ever existing.
    nonisolated(unsafe) var closedUntil: TimeInterval = 0

    var isClosed: Bool { isMuted || ProcessInfo.processInfo.systemUptime < closedUntil }

    init(micFormat: AVAudioFormat, targetFormat: AVAudioFormat, continuation: AsyncStream<AnalyzerInput>.Continuation) {
        self.targetFormat = targetFormat
        self.continuation = continuation
        converter = Self.sameFormat(micFormat, targetFormat) ? nil : Self.converter(from: micFormat, to: targetFormat)
    }

    /// A multichannel input has no layout that mixes down to mono (voice processing can report its
    /// processed voice on channel 0 of a discrete layout), so an unmapped converter writes silence.
    /// A mono target takes channel 0.
    static func converter(from micFormat: AVAudioFormat, to targetFormat: AVAudioFormat) -> AVAudioConverter? {
        let converter = AVAudioConverter(from: micFormat, to: targetFormat)
        if targetFormat.channelCount == 1, micFormat.channelCount > 1 { converter?.channelMap = [0] }
        return converter
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        if isClosed { return }
        guard let converter else {
            continuation.yield(AnalyzerInput(buffer: buffer))
            return
        }
        if let converted = Self.convert(buffer, converter: converter, targetFormat: targetFormat) {
            continuation.yield(AnalyzerInput(buffer: converted))
        }
    }

    func finish() { continuation.finish() }

    /// The smoothed input level when it is time to publish one (20 Hz at most).
    func publishableLevel(_ buffer: AVAudioPCMBuffer) -> Float? {
        meter.ingest(rms: isClosed ? 0 : Self.rms(of: buffer), at: ProcessInfo.processInfo.systemUptime)
    }

    static func sameFormat(_ lhs: AVAudioFormat, _ rhs: AVAudioFormat) -> Bool {
        lhs.sampleRate == rhs.sampleRate && lhs.channelCount == rhs.channelCount
            && lhs.commonFormat == rhs.commonFormat && lhs.isInterleaved == rhs.isInterleaved
    }

    private static func convert(
        _ buffer: AVAudioPCMBuffer, converter: AVAudioConverter, targetFormat: AVAudioFormat
    ) -> AVAudioPCMBuffer? {
        let ratio = targetFormat.sampleRate / buffer.format.sampleRate
        let capacity = max(1, AVAudioFrameCount(ceil(Double(buffer.frameLength) * ratio)) + 32)
        guard let output = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: capacity) else { return nil }
        let input = SendableAudioPCMBuffer(buffer)
        final class OnceFlag: @unchecked Sendable { var value = false }
        let provided = OnceFlag()
        var failure: NSError?
        let status = converter.convert(to: output, error: &failure) { @Sendable _, outStatus in
            if provided.value {
                outStatus.pointee = .noDataNow
                return nil
            }
            provided.value = true
            outStatus.pointee = .haveData
            return input.value
        }
        guard failure == nil else { return nil }
        switch status {
        case .haveData, .inputRanDry: return output.frameLength > 0 ? output : nil
        case .endOfStream, .error: return nil
        @unknown default: return nil
        }
    }

    private static func rms(of buffer: AVAudioPCMBuffer) -> Float {
        let frames = Int(buffer.frameLength)
        guard frames > 0 else { return 0 }
        if let channels = buffer.floatChannelData {
            return AudioLevelMeter.rms(UnsafeBufferPointer(start: channels[0], count: frames))
        }
        if let channels = buffer.int16ChannelData {
            let scale = 1 / Float(Int16.max)
            let samples = (0..<frames).map { Float(channels[0][$0]) * scale }
            return samples.withUnsafeBufferPointer { AudioLevelMeter.rms($0) }
        }
        return 0
    }
}

enum TalkRecognitionError: Error, LocalizedError {
    case unavailable
    case noModel(String)

    var errorDescription: String? {
        switch self {
        case .unavailable: String(localized: "Speech recognition is not available on this iPhone.")
        case .noModel(let language): String(localized: "No speech recognition model for \(language).")
        }
    }
}

/// Which part of a recognizer result still belongs to the utterance in progress.
enum TalkResultWindow {
    struct Run: Equatable {
        let text: String
        /// Where the run starts in the audio (seconds); nil when the recognizer gave no time.
        let start: Double?
    }

    /// The text of the runs that start at or after `cutoff`; runs without a time stay. Everything when `cutoff` is nil.
    static func text(of runs: [Run], startingAt cutoff: Double?) -> String {
        guard let cutoff else { return runs.map(\.text).joined() }
        return runs.filter { ($0.start ?? cutoff) >= cutoff }.map(\.text).joined()
    }
}

/// On-device recognition with SpeechAnalyzer + SpeechTranscriber (volatile results). Microphone
/// buffers go in through `TalkInputFeeder` (audio thread); text comes out finalized + volatile on the
/// main actor.
@MainActor
final class TalkRecognitionSession {
    struct Update: Equatable {
        /// Everything recognized since the last `clear()`: finalized text plus the volatile tail.
        let text: String
        /// The latest result was final: the recognizer will not change what it said.
        let isFinal: Bool
    }

    let locale: Locale
    let feeder: TalkInputFeeder
    var onUpdate: ((Update) -> Void)?

    private let analyzer: SpeechAnalyzer
    private let transcriber: SpeechTranscriber
    private var finalized = ""
    private var volatile = ""
    /// Audio time (seconds) the recognizer has reported up to, and the point `clear()` last drew:
    /// words that start before it belong to an utterance already handed on.
    private var reportedUntil: Double = 0
    private var handedOverUntil: Double?
    private var resultTask: Task<Void, Never>?

    var text: String { finalized + volatile }

    private init(locale: Locale, transcriber: SpeechTranscriber, analyzer: SpeechAnalyzer, feeder: TalkInputFeeder) {
        self.locale = locale
        self.transcriber = transcriber
        self.analyzer = analyzer
        self.feeder = feeder
    }

    nonisolated static var isSupported: Bool { SpeechTranscriber.isAvailable }

    /// Resolves the language, installs its model when needed (`onPreparing` while that runs) and starts analyzing.
    static func start(
        preferred: [String], micFormat: AVAudioFormat, onPreparing: @escaping (Bool) -> Void,
        onProgress: @escaping @MainActor (Double) -> Void
    ) async throws -> TalkRecognitionSession {
        guard SpeechTranscriber.isAvailable else { throw TalkRecognitionError.unavailable }
        let locale = try await resolvedLocale(preferred: preferred)
        let installed = await SpeechTranscriber.installedLocales
        let transcriber = SpeechTranscriber(
            locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults],
            attributeOptions: [.audioTimeRange])
        if !installed.contains(where: { $0.identifier(.bcp47) == locale.identifier(.bcp47) }),
           let install = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            onPreparing(true)
            defer { onPreparing(false) }
            let progress = install.progress
            let watcher = Task { @MainActor in
                while !Task.isCancelled {
                    onProgress(progress.fractionCompleted)
                    try? await Task.sleep(for: .milliseconds(250))
                }
            }
            defer { watcher.cancel() }
            try await install.downloadAndInstall()
        }
        // A voice-processing input can report a multichannel format no analyzer format is "compatible"
        // with; the feeder converts the microphone to the target either way.
        var target = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber], considering: micFormat)
        if target == nil { target = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) }
        guard let target else { throw TalkRecognitionError.unavailable }
        let (inputs, continuation) = AsyncStream<AnalyzerInput>.makeStream()
        let feeder = TalkInputFeeder(micFormat: micFormat, targetFormat: target, continuation: continuation)
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        try await analyzer.prepareToAnalyze(in: target)
        let session = TalkRecognitionSession(locale: locale, transcriber: transcriber, analyzer: analyzer, feeder: feeder)
        session.beginReading()
        try await analyzer.start(inputSequence: inputs)
        return session
    }

    /// Forgets what was recognized so far (an utterance was handed on). What the recognizer still
    /// says about that stretch of audio afterwards (its final, a longer tail) is dropped, so the
    /// same words never become a second turn.
    func clear() {
        finalized = ""
        volatile = ""
        handedOverUntil = reportedUntil
    }

    func cancel() async {
        feeder.finish()
        resultTask?.cancel()
        await analyzer.cancelAndFinishNow()
    }

    private func beginReading() {
        let results = transcriber.results
        resultTask = Task { @MainActor [weak self] in
            do {
                for try await result in results {
                    guard let self else { return }
                    self.take(result)
                }
            } catch {
                NSLog("[talk] recognition ended: %@", error.localizedDescription)
            }
        }
    }

    private func take(_ result: SpeechTranscriber.Result) {
        reportedUntil = max(reportedUntil, result.range.end.seconds)
        let runs = result.text.runs.map {
            TalkResultWindow.Run(text: String(result.text[$0.range].characters), start: $0.audioTimeRange?.start.seconds)
        }
        let piece = TalkResultWindow.text(of: runs, startingAt: handedOverUntil)
        let isFinal = result.isFinal
        if piece.isEmpty {
            if isFinal { volatile = "" }
            return
        }
        let joined = finalized.isEmpty || piece.first?.isWhitespace == true ? piece : " " + piece
        if isFinal {
            finalized += joined
            volatile = ""
        } else {
            volatile = joined
        }
        onUpdate?(Update(text: text, isFinal: isFinal))
    }

    // MARK: Languages

    /// The model for the first of the device's languages that has one: an installed model of the same
    /// language beats the system's "equivalent" (which may need a download). English is the last resort.
    static func resolvedLocale(preferred: [String]) async throws -> Locale {
        let installed = await SpeechTranscriber.installedLocales
        let wanted = (preferred + ["en-US"]).map { Locale(identifier: $0) }
        for locale in wanted {
            if let match = TalkRecognitionLocale.installedMatch(for: locale, in: installed) { return match }
            if let supported = await SpeechTranscriber.supportedLocale(equivalentTo: locale) { return supported }
        }
        throw TalkRecognitionError.noModel(wanted.first?.identifier ?? "")
    }
}

enum TalkRecognitionLocale {
    /// The installed model for `wanted`: the same language and region, else the same language.
    static func installedMatch(for wanted: Locale, in installed: [Locale]) -> Locale? {
        let language = wanted.language.languageCode?.identifier
        let sameLanguage = installed.filter { $0.language.languageCode?.identifier == language }
        return installed.first { $0.identifier(.bcp47) == wanted.identifier(.bcp47) }
            ?? sameLanguage.first { $0.region?.identifier == wanted.region?.identifier }
            ?? sameLanguage.first
    }
}
