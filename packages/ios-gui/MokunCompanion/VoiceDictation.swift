import AVFoundation
import Speech
import SwiftUI

/// On-device speech-to-text for the composer. Streams a live transcript while
/// recording; the caller appends it to the message draft. Uses on-device
/// recognition when available (private, no network).
@MainActor
final class VoiceDictation: ObservableObject {
    @Published var isRecording = false
    /// The mic is released and the recognizer is delivering its last words.
    @Published var isFinishing = false
    @Published var transcript = ""
    @Published var errorText: String?

    private let recognizer: SFSpeechRecognizer?
    private let audioEngine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var observers: [NSObjectProtocol] = []
    private var finishTimeout: Task<Void, Never>?
    /// A start waits on the permission prompts; a second tap meanwhile must not begin a second session.
    private var starting = false
    /// Tells a late callback of an earlier session from the current one.
    private var generation = 0

    /// How long the recognizer may take for its last words after the mic is released.
    /// @provenance design
    private static let finishGrace: Duration = .seconds(1.5)

    init() {
        let tag = RecognizerLocale.pick(
            preferred: Locale.preferredLanguages,
            supported: SFSpeechRecognizer.supportedLocales().map(\.identifier))
        recognizer = tag.flatMap { SFSpeechRecognizer(locale: Locale(identifier: $0)) } ?? SFSpeechRecognizer()
    }

    var isAvailable: Bool { recognizer?.isAvailable ?? false }

    func toggle() {
        if isRecording { stop() } else { start() }
    }

    func start() {
        guard !isRecording, !isFinishing, !starting else { return }
        starting = true
        errorText = nil
        transcript = ""
        Task {
            defer { starting = false }
            let auth = await Self.requestSpeechAuthorization()
            guard auth == .authorized else {
                self.errorText = String(localized: "Speech access denied — enable it in Settings.")
                return
            }
            guard await AVAudioApplication.requestRecordPermission() else {
                self.errorText = String(localized: "Microphone access denied — enable it in Settings.")
                return
            }
            self.beginSession()
        }
    }

    /// TCC answers a first-time request on a background queue; the handler
    /// must stay nonisolated or Swift 6 traps on entry.
    private nonisolated static func requestSpeechAuthorization() async -> SFSpeechRecognizerAuthorizationStatus {
        await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { @Sendable status in
                continuation.resume(returning: status)
            }
        }
    }

    private func beginSession(onDevice: Bool? = nil) {
        guard let recognizer, recognizer.isAvailable else {
            errorText = String(localized: "Speech recognition unavailable.")
            return
        }
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.record, mode: .measurement, options: .duckOthers)
            try session.setActive(true, options: .notifyOthersOnDeactivation)
        } catch {
            errorText = String(localized: "Couldn't start the microphone.")
            return
        }

        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        // On-device first (private, offline); a device that supports it but lacks the language asset
        // fails at once, so a retry runs on Apple's recognizer like the system dictation.
        let wantsOnDevice = onDevice ?? recognizer.supportsOnDeviceRecognition
        req.requiresOnDeviceRecognition = wantsOnDevice
        request = req

        let input = audioEngine.inputNode
        let format = input.outputFormat(forBus: 0)
        // No input device leaves a zero-rate format, and a tap on it traps.
        guard format.sampleRate > 0, format.channelCount > 0 else {
            errorText = String(localized: "No microphone available.")
            cleanup()
            return
        }
        // The tap runs on the audio render thread: it must not touch actor state.
        let sink = RecognitionRequestSink(req)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { @Sendable buffer, _ in
            sink.append(buffer)
        }
        audioEngine.prepare()
        do {
            try audioEngine.start()
        } catch {
            input.removeTap(onBus: 0)
            errorText = String(localized: "Couldn't start audio.")
            cleanup()
            return
        }
        isRecording = true
        generation += 1
        let current = generation
        observeInterruptions()

        // Speech calls this on its own queue: read the result there, hop with plain values.
        task = recognizer.recognitionTask(with: req) { @Sendable [weak self] result, error in
            let text = result?.bestTranscription.formattedString
            let failure = error?.localizedDescription
            let ended = error != nil || (result?.isFinal ?? false)
            Task { @MainActor in
                guard let self, self.generation == current else { return }
                if let text {
                    self.transcript = text
                }
                guard ended else { return }
                guard self.isRecording else {
                    self.cleanup()
                    return
                }
                // A failure while still recording is one to report (or to retry off-device).
                let heardNothing = self.transcript.isEmpty
                self.stop()
                self.cleanup()
                guard let failure, heardNothing else { return }
                if wantsOnDevice {
                    self.beginSession(onDevice: false)
                } else {
                    self.errorText = String(localized: "Dictation stopped: \(failure)")
                }
            }
        }
    }

    /// Releases the mic and lets the recognizer deliver the words it still holds, for a bounded moment.
    func stop() {
        guard isRecording else { return }
        isRecording = false
        audioEngine.stop()
        audioEngine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        isFinishing = true
        let current = generation
        finishTimeout = Task { [weak self] in
            try? await Task.sleep(for: Self.finishGrace)
            guard !Task.isCancelled, let self, self.generation == current else { return }
            self.cleanup()
        }
    }

    /// An interruption (call, Siri), a route or engine change, or the app leaving the foreground ends the session.
    private func observeInterruptions() {
        guard observers.isEmpty else { return }
        let center = NotificationCenter.default
        let names: [Notification.Name] = [
            AVAudioSession.interruptionNotification, .AVAudioEngineConfigurationChange,
            UIApplication.willResignActiveNotification
        ]
        observers = names.map { name in
            center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in self?.stop() }
            }
        }
    }

    private func cleanup() {
        finishTimeout?.cancel()
        finishTimeout = nil
        task?.cancel()
        task = nil
        request = nil
        isFinishing = false
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
        observers = []
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

/// Audio-thread half of dictation: the tap appends here without touching the
/// main actor. `endAudio()` stays with `VoiceDictation.stop()` after the tap is removed.
private final class RecognitionRequestSink: @unchecked Sendable {
    private let request: SFSpeechAudioBufferRecognitionRequest

    init(_ request: SFSpeechAudioBufferRecognitionRequest) {
        self.request = request
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        request.append(buffer)
    }
}
