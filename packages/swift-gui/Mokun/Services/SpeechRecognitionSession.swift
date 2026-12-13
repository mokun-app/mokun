// Services/SpeechRecognitionSession.swift
// On-device recognition with SpeechAnalyzer + SpeechTranscriber (volatile results), the one
// recognizer behind dictation and talk mode. Microphone buffers go in through `SpeechInputFeeder`
// (audio thread), text comes out as finalized + volatile on the main actor.

import AVFoundation
import Foundation
import Speech

private final class SendableAudioPCMBuffer: @unchecked Sendable {
    let value: AVAudioPCMBuffer
    init(_ value: AVAudioPCMBuffer) { self.value = value }
}

/// Audio-thread half of recognition. Apple calls the input tap on the render thread, so nothing
/// here is MainActor isolated (Swift 6 traps on an isolated closure entered off-main). After setup
/// only the render thread touches `converter` and `meter`.
final class SpeechInputFeeder: @unchecked Sendable {
    private let converter: AVAudioConverter?
    private let targetFormat: AVAudioFormat
    private let continuation: AsyncStream<AnalyzerInput>.Continuation
    private var meter = DictationLevelMeter()
    /// While muted the microphone feeds nothing (talk mode's mute button).
    nonisolated(unsafe) var isMuted = false
    /// Until this system uptime the microphone feeds nothing either: it carries talk mode's own
    /// answer (no echo cancellation). Closing the input, not filtering results, keeps a late
    /// result for that audio from ever existing.
    nonisolated(unsafe) var closedUntil: TimeInterval = 0

    var isClosed: Bool { isMuted || ProcessInfo.processInfo.systemUptime < closedUntil }

    init(micFormat: AVAudioFormat, targetFormat: AVAudioFormat, continuation: AsyncStream<AnalyzerInput>.Continuation) {
        self.targetFormat = targetFormat
        self.continuation = continuation
        converter = Self.sameFormat(micFormat, targetFormat) ? nil : Self.converter(from: micFormat, to: targetFormat)
    }

    /// A multichannel input has no layout that mixes down to mono (voice processing reports its
    /// processed voice on channel 0 of a discrete 18-channel layout; audio interfaces are discrete
    /// too), so an unmapped converter writes silence. A mono target takes channel 0.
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
        lhs.sampleRate == rhs.sampleRate
            && lhs.channelCount == rhs.channelCount
            && lhs.commonFormat == rhs.commonFormat
            && lhs.isInterleaved == rhs.isInterleaved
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
            return DictationLevelMeter.rms(UnsafeBufferPointer(start: channels[0], count: frames))
        }
        if let channels = buffer.int16ChannelData {
            let scale = 1 / Float(Int16.max)
            let samples = (0..<frames).map { Float(channels[0][$0]) * scale }
            return samples.withUnsafeBufferPointer { DictationLevelMeter.rms($0) }
        }
        return 0
    }

    static func hasAudibleSignal(_ buffer: AVAudioPCMBuffer) -> Bool {
        let frames = min(Int(buffer.frameLength), 2_048)
        guard frames > 0 else { return false }
        /// Peak below which a buffer counts as silence.
        let threshold: Float = 0.002
        if let channel = buffer.floatChannelData?[0] {
            return (0..<frames).contains { abs(channel[$0]) > threshold }
        }
        if let channel = buffer.int16ChannelData?[0] {
            return (0..<frames).contains { abs(Float(channel[$0]) / Float(Int16.max)) > threshold }
        }
        return false
    }
}

enum SpeechRecognitionError: Error, LocalizedError {
    case unavailable
    case noModel(String)

    var errorDescription: String? {
        switch self {
        case .unavailable:
            String(localized: "Speech recognition is not available on this Mac.")
        case .noModel(let language):
            String(localized: "No speech recognition model for \(language).")
        }
    }
}

@MainActor
final class SpeechRecognitionSession {
    struct Update: Equatable {
        /// Everything recognized since the last `clear()`: finalized text plus the volatile tail.
        let text: String
        /// The latest result was final: the recognizer will not change what it said.
        let isFinal: Bool
    }

    let locale: Locale
    let feeder: SpeechInputFeeder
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

    private init(locale: Locale, transcriber: SpeechTranscriber, analyzer: SpeechAnalyzer, feeder: SpeechInputFeeder) {
        self.locale = locale
        self.transcriber = transcriber
        self.analyzer = analyzer
        self.feeder = feeder
    }

    /// Resolves the language, installs its model when needed (`onPreparing` while that runs) and starts analyzing.
    static func start(
        selection: String, micFormat: AVAudioFormat, onPreparing: @escaping (Bool) -> Void,
        onProgress: (@MainActor (Double) -> Void)? = nil
    ) async throws -> SpeechRecognitionSession {
        TalkDebugLog.write("recognition: isAvailable=\(SpeechTranscriber.isAvailable) mic=\(micFormat)")
        guard SpeechTranscriber.isAvailable else { throw SpeechRecognitionError.unavailable }
        let locale = try await resolvedLocale(selection: selection)
        let installedNow = await SpeechTranscriber.installedLocales
        TalkDebugLog.write("recognition: locale=\(locale.identifier(.bcp47)) installed=\(installedNow.map { $0.identifier(.bcp47) })")
        let transcriber = SpeechTranscriber(
            locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults], attributeOptions: [.audioTimeRange]
        )
        if !installedNow.contains(where: { $0.identifier(.bcp47) == locale.identifier(.bcp47) }),
           let install = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
            onPreparing(true)
            defer { onPreparing(false) }
            let progress = install.progress
            let watcher = Task { @MainActor in
                while !Task.isCancelled {
                    onProgress?(progress.fractionCompleted)
                    try? await Task.sleep(for: .milliseconds(250))
                }
            }
            defer { watcher.cancel() }
            try await install.downloadAndInstall()
        }
        // With voice processing on, the input node reports a multichannel format no analyzer
        // format is "compatible" with; the feeder converts the mic to the target either way.
        var target = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber], considering: micFormat)
        if target == nil { target = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) }
        TalkDebugLog.write("recognition: target=\(String(describing: target))")
        guard let target else { throw SpeechRecognitionError.unavailable }
        let (inputs, continuation) = AsyncStream<AnalyzerInput>.makeStream()
        let feeder = SpeechInputFeeder(micFormat: micFormat, targetFormat: target, continuation: continuation)
        let analyzer = SpeechAnalyzer(modules: [transcriber])
        try await analyzer.prepareToAnalyze(in: target)
        let session = SpeechRecognitionSession(locale: locale, transcriber: transcriber, analyzer: analyzer, feeder: feeder)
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

    /// Ends the input and waits for the recognizer to settle what it heard.
    func finish() async {
        feeder.finish()
        try? await analyzer.finalizeAndFinishThroughEndOfInput()
        await resultTask?.value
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
                NSLog("[speech] recognition ended: %@", error.localizedDescription)
            }
        }
    }

    private func take(_ result: SpeechTranscriber.Result) {
        reportedUntil = max(reportedUntil, result.range.end.seconds)
        let runs = result.text.runs.map {
            SpeechResultWindow.Run(text: String(result.text[$0.range].characters), start: $0.audioTimeRange?.start.seconds)
        }
        let piece = SpeechResultWindow.text(of: runs, startingAt: handedOverUntil)
        let isFinal = result.isFinal
        if piece.isEmpty {
            if isFinal { volatile = "" }
            return
        }
        if isFinal {
            let joined = finalized.isEmpty || piece.first?.isWhitespace == true ? piece : " " + piece
            finalized += joined
            volatile = ""
        } else {
            volatile = finalized.isEmpty || piece.first?.isWhitespace == true ? piece : " " + piece
        }
        onUpdate?(Update(text: text, isFinal: isFinal))
    }

    // MARK: Languages

    /// The model for the user's pick: an installed one of the same language beats the system's "equivalent".
    /// "Automatic" cannot detect the spoken language (the transcriber needs one fixed locale), so it
    /// reads device facts: an installed model of the device region's language, then the preferred
    /// languages in order, then English.
    static func resolvedLocale(selection: String) async throws -> Locale {
        let installed = await SpeechTranscriber.installedLocales
        let isAutomatic = selection == VoiceService.dictationLanguageAuto
        if isAutomatic,
           let regional = SpeechLanguageChoice.automatic(
               installed: installed.map { $0.identifier(.bcp47) },
               region: Locale.current.region?.identifier,
               preferred: Locale.preferredLanguages
           ),
           let match = installed.first(where: { $0.identifier(.bcp47) == regional }) {
            return match
        }
        let wanted = isAutomatic
            ? Locale.preferredLanguages.map { Locale(identifier: $0) } + [Locale(identifier: "en-US")]
            : [Locale(identifier: selection)]
        for locale in wanted {
            let language = locale.language.languageCode?.identifier
            let sameLanguage = installed.filter { $0.language.languageCode?.identifier == language }
            if let exact = installed.first(where: { $0.identifier(.bcp47) == locale.identifier(.bcp47) })
                ?? sameLanguage.first(where: { $0.region?.identifier == locale.region?.identifier })
                ?? sameLanguage.first {
                return exact
            }
            if let supported = await SpeechTranscriber.supportedLocale(equivalentTo: locale) { return supported }
        }
        throw SpeechRecognitionError.noModel(wanted.first?.identifier ?? "")
    }

    nonisolated static var isSupported: Bool { SpeechTranscriber.isAvailable }

    nonisolated static func supportedLanguages() async -> [Locale] {
        await SpeechTranscriber.supportedLocales
    }

    nonisolated static func installedLanguages() async -> [Locale] {
        await SpeechTranscriber.installedLocales
    }
}

/// Which part of a recognizer result still belongs to the utterance in progress.
enum SpeechResultWindow {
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

/// Which languages the talk footer offers and what "Automatic" listens in. Pure, so it is testable
/// without the Speech framework.
enum SpeechLanguageChoice {
    /// The installed model for "Automatic": one of the device region's (DE, AT, CH list German),
    /// the preferred-language order breaking a tie between several. Nil when the region has none
    /// installed: the caller then walks the preferred languages.
    static func automatic(installed: [String], region: String?, preferred: [String]) -> String? {
        guard let region else { return nil }
        let preferredLanguages = preferred.compactMap { Locale(identifier: $0).language.languageCode?.identifier }
        let inRegion = installed.filter { Locale(identifier: $0).region?.identifier == region }
        return inRegion.enumerated().min { lhs, rhs in
            let left = rank(lhs.element, in: preferredLanguages)
            let right = rank(rhs.element, in: preferredLanguages)
            return left == right ? lhs.offset < rhs.offset : left < right
        }?.element
    }

    /// The footer menu: installed languages plus the one in use, by localized name.
    static func menu(installed: [String], current: String?, displayName: (String) -> String) -> [String] {
        var ids = installed
        if let current, !current.isEmpty, !ids.contains(current) { ids.append(current) }
        return ids.sorted { displayName($0).localizedCaseInsensitiveCompare(displayName($1)) == .orderedAscending }
    }

    private static func rank(_ identifier: String, in preferredLanguages: [String]) -> Int {
        let language = Locale(identifier: identifier).language.languageCode?.identifier
        return preferredLanguages.firstIndex { $0 == language } ?? preferredLanguages.count
    }
}
