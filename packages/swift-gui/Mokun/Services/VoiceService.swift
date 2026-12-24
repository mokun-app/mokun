// Services/VoiceService.swift
// Dictation into the composer (on-device SpeechAnalyzer, see `SpeechRecognitionSession`).
// Read-aloud and the model-terms consent live in `VoiceService+ReadAloud.swift`.

import AVFoundation
import AudioToolbox
import CoreAudio
import Foundation
import SwiftUI

@MainActor
@Observable
final class VoiceService: NSObject {
    static let shared = VoiceService()
    nonisolated static let dictationAudioDeviceAuto = "auto"
    nonisolated static let dictationAudioDeviceSystemDefault = "system"
    nonisolated static let dictationLanguageAuto = "auto"
    nonisolated static let readAloudAudioDeviceAuto = "auto"
    nonisolated static let readAloudAudioDeviceSystemDefault = "system"

    // MARK: - Dictation state

    var isRecording = false
    var dictationError: String?
    /// Live transcription of the current utterance (replaces as it refines).
    var partialTranscript = ""
    /// Smoothed microphone level, 0…1, while recording (`DictationLevelMeter`).
    private(set) var inputLevel: Float = 0
    /// When the current recording began; drives the pill's elapsed time.
    private(set) var recordingStartedAt: Date?
    /// The system downloads the speech model of the chosen language (first use of a language).
    private(set) var isPreparingSpeechModel = false

    private var audioEngine: AVAudioEngine?
    private var recognition: SpeechRecognitionSession?
    private var dictationStopTask: Task<Void, Never>?
    /// The permission prompts, model download and device lookup before the engine starts.
    private var dictationStartTask: Task<Void, Never>?
    /// Identifies one dictation; a callback of an earlier one is ignored.
    private var dictationSession = 0
    private var receivedAudioBuffers = false
    private var receivedAudibleInput = false
    /// Called with the final transcript when dictation ends.
    private var onFinalTranscript: ((String) -> Void)?

    // MARK: - Read-aloud and consent state (VoiceService+ReadAloud.swift)

    var speakingMessageId: String?
    /// Why the last read-aloud did not play (refused, stream or audio engine failed); cleared by the next read-aloud or `dismissReadAloudFailure()`.
    var readAloudFailure: String?
    /// The model terms waiting for the user's answer; a sheet shows them.
    var consentRequest: SpeechConsentRequest?
    /// True while the acceptance travels to the runtime.
    @ObservationIgnored var isResolvingConsent = false
    @ObservationIgnored var consentContinuation: CheckedContinuation<Bool, Never>?
    @ObservationIgnored var readAloudTask: Task<Void, Never>?
    @ObservationIgnored var readAloudPlayer: SpeechPlayer?
    @ObservationIgnored var readAloudStreamId: String?

    private override init() {
        super.init()
    }

    // MARK: - Dictation

    func toggleDictation(onFinal: @escaping (String) -> Void) {
        if isRecording {
            stopDictation()
        } else if dictationStartTask != nil {
            cancelPendingDictationStart()
        } else {
            startDictation(onFinal: onFinal)
        }
    }

    /// Drops a start that still waits for its permission or speech model; nothing when none does.
    func cancelPendingDictationStart() {
        guard dictationStartTask != nil, !isRecording else { return }
        dictationSession += 1
        dictationStartTask?.cancel()
        dictationStartTask = nil
        isPreparingSpeechModel = false
    }

    private func startDictation(onFinal: @escaping (String) -> Void) {
        stopAudioCapture()
        dictationStopTask?.cancel()
        dictationStopTask = nil
        dictationError = nil
        partialTranscript = ""
        receivedAudioBuffers = false
        receivedAudibleInput = false
        onFinalTranscript = onFinal

        dictationSession += 1
        let session = dictationSession
        dictationStartTask = Task {
            defer { if dictationSession == session { dictationStartTask = nil } }
            guard await Self.requestMicrophoneAccess() else {
                if dictationSession == session {
                    self.dictationError = String(localized: "Microphone permission denied. Enable it in System Settings > Privacy & Security > Microphone.")
                }
                return
            }
            guard dictationSession == session else { return }
            // CoreAudio device enumeration blocks: keep it off the main actor.
            let device = await Task.detached { Self.resolvedDictationInputDevice() }.value
            guard dictationSession == session else { return }
            await self.beginAudioSession(inputDevice: device, session: session)
        }
    }

    /// Speech-recognition models need the microphone; without this explicit request the tap can
    /// deliver silence (no prompt, no error) and dictation captures nothing.
    nonisolated static func requestMicrophoneAccess() async -> Bool {
        await AVCaptureDevice.requestAccess(for: .audio)
    }

    private func beginAudioSession(inputDevice: DictationInputDevice?, session: Int) async {
        let engine = AVAudioEngine()
        let inputNode = engine.inputNode
        if let device = inputDevice {
            let status = Self.selectDictationInputDevice(device, on: inputNode)
            guard status == noErr else {
                dictationError = String(localized: "Could not use the selected microphone (CoreAudio error \(Int(status))).")
                return
            }
        }
        let microphoneFormat = inputNode.inputFormat(forBus: 0)
        guard microphoneFormat.sampleRate > 0 else {
            dictationError = String(localized: "No microphone input available.")
            return
        }

        let selection = UserDefaults.standard.string(forKey: MokunDefaultsKey.dictationLanguage) ?? Self.dictationLanguageAuto
        let recognition: SpeechRecognitionSession
        do {
            recognition = try await SpeechRecognitionSession.start(
                selection: selection, micFormat: microphoneFormat
            ) { [weak self] preparing in self?.isPreparingSpeechModel = preparing }
        } catch {
            guard dictationSession == session else { return }
            dictationError = error.localizedDescription
            return
        }
        guard dictationSession == session else {
            await recognition.cancel()
            return
        }

        let feeder = recognition.feeder
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: microphoneFormat) { @Sendable [weak self] buffer, _ in
            let audible = SpeechInputFeeder.hasAudibleSignal(buffer)
            let level = feeder.publishableLevel(buffer)
            Task { @MainActor in
                self?.receivedAudioBuffers = true
                if audible { self?.receivedAudibleInput = true }
                if let level, self?.isRecording == true { self?.inputLevel = level }
            }
            feeder.append(buffer)
        }
        recognition.onUpdate = { [weak self] update in
            guard let self, self.dictationSession == session else { return }
            self.partialTranscript = update.text
        }
        self.recognition = recognition
        audioEngine = engine
        partialTranscript = ""
        inputLevel = 0
        recordingStartedAt = Date()
        isRecording = true

        do {
            engine.prepare()
            try engine.start()
        } catch {
            dictationError = String(localized: "Could not start the microphone: \(error.localizedDescription)")
            finishDictation(with: "")
        }
    }

    /// Ends the capture; the recognizer gets a moment to settle what it heard, then the text is delivered.
    func stopDictation() {
        guard isRecording, let recognition else { return }
        stopAudioCapture()
        let session = dictationSession
        dictationStopTask?.cancel()
        dictationStopTask = Task { @MainActor in
            Task { @MainActor in
                await recognition.finish()
                if self.dictationSession == session { self.finishDictation(with: recognition.text) }
            }
            try? await Task.sleep(for: Self.settleLimit)
            guard !Task.isCancelled, self.dictationSession == session else { return }
            self.finishDictation(with: recognition.text)
        }
    }

    /// How long the recognizer may take to finalize after the user stopped.
    /// @provenance design
    nonisolated static let settleLimit: Duration = .milliseconds(1_500)

    private func finishDictation(with transcript: String) {
        guard isRecording else { return }
        dictationSession += 1
        isRecording = false
        inputLevel = 0
        recordingStartedAt = nil
        dictationStopTask?.cancel()
        dictationStopTask = nil
        stopAudioCapture()
        let finished = recognition
        recognition = nil
        Task { await finished?.cancel() }
        let final = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
        partialTranscript = ""
        if !final.isEmpty {
            onFinalTranscript?(final)
        } else if dictationError == nil {
            dictationError = emptyDictationMessage()
        }
        onFinalTranscript = nil
    }

    private func stopAudioCapture() {
        audioEngine?.stop()
        audioEngine?.inputNode.removeTap(onBus: 0)
        audioEngine = nil
    }

    private func emptyDictationMessage() -> String {
        if !receivedAudioBuffers {
            return String(localized: "No microphone audio reached Mokun. Check System Settings > Sound > Input and make sure the selected input device is active.")
        }
        if !receivedAudibleInput {
            return String(localized: "The microphone input looked silent. Check the input level in System Settings > Sound > Input, then try again.")
        }
        return String(localized: "Microphone audio reached Mokun, but Apple Speech returned no transcript. Try speaking a little longer, or check the Speech Recognition language in System Settings.")
    }
}
