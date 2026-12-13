// Services/TalkAudioPlan.swift
// Which input attempts talk mode makes on this Mac, and which inputs failed voice processing.

import Foundation

/// Which input attempts talk mode makes, and which inputs it has learned cannot do voice
/// processing (CoreAudio -10875 on virtual and Continuity inputs), so the next start skips them.
enum TalkAudioPlan {
    struct Attempt: Equatable {
        /// The input chosen under Dictation (nil: the system default input).
        let usesChosenInput: Bool
        let voiceProcessing: Bool
    }

    static let failedInputsKey = MokunDefaultsKey.talkVoiceProcessingFailedInputs

    /// Whether the answer cannot reach the microphone through the air: headphones on a Bluetooth
    /// link or the jack, or a USB device that is both the input and the output (a headset).
    static func isolatesPlayback(
        transport: VoiceService.AudioTransport, isHeadphoneJack: Bool, sharesDeviceWithInput: Bool
    ) -> Bool {
        switch transport {
        case .bluetooth: true
        case .builtIn: isHeadphoneJack
        case .usb: sharesDeviceWithInput
        default: false
        }
    }

    /// Whether talk may listen while its answer plays. Voice processing removes the answer well
    /// enough only with the built-in microphone and built-in speakers (one device clock); a
    /// separate microphone (USB, webcam) beside the speakers still hears it through voice
    /// processing, and the recognizer turns that into barge-ins and turns of its own.
    static func listensWhilePlaying(
        voiceProcessing: Bool, isolatedPlayback: Bool, inputBuiltIn: Bool, outputTransport: VoiceService.AudioTransport
    ) -> Bool {
        isolatedPlayback || (voiceProcessing && inputBuiltIn && outputTransport == .builtIn)
    }

    /// The key a failed voice-processing start is remembered by: it depends on the input and the
    /// output together, and on the system release, so an update gets a fresh try.
    static func pairKey(input: String?, output: String?, role: String, system: String = currentSystem) -> String {
        "\(input ?? role)|\(output ?? "default-output")|\(system)"
    }

    static var currentSystem: String { ProcessInfo.processInfo.operatingSystemVersionString }

    /// Whether a failed bring-up says the audio unit could not run voice processing (an AVFAudio
    /// or CoreAudio status), rather than something else in the graph failing (no recognizer
    /// model, no input format): only the first is a fact about the device pair worth remembering.
    static func isVoiceProcessingFailure(_ error: Error) -> Bool {
        let domain = (error as NSError).domain
        return domain == "com.apple.coreaudio.avfaudio" || domain == NSOSStatusErrorDomain
    }

    /// Without acoustic echo (isolated playback) one plain attempt, full duplex. Otherwise voice
    /// processing on the input talk listens to, then that input without it; a pair known to fail
    /// voice processing is skipped, the last attempt never is. A chosen input is never traded for
    /// the system one: the system input is what the choice passed over (a virtual device, or not
    /// the microphone the user picked), so echo cancellation on it hears nobody.
    static func attempts(
        hasChosenInput: Bool, systemUID: String?, chosenUID: String?, failed: Set<String>, isolatedPlayback: Bool = false
    ) -> [Attempt] {
        let plain = Attempt(usesChosenInput: hasChosenInput, voiceProcessing: false)
        if isolatedPlayback { return [plain] }
        let key = hasChosenInput ? chosenUID : systemUID
        if key.map(failed.contains) ?? false { return [plain] }
        return [Attempt(usesChosenInput: hasChosenInput, voiceProcessing: true), plain]
    }

    /// Whether the audio graph has to be rebuilt after a route or configuration change: its engine
    /// stopped, or the devices (and so the echo-cancellation decision) are no longer the ones it was built for.
    static func needsRebuild(engineRunning: Bool, builtFor: String, now: String) -> Bool {
        !engineRunning || builtFor != now
    }

    static func failedInputs(_ defaults: UserDefaults = .standard) -> Set<String> {
        Set(defaults.stringArray(forKey: failedInputsKey) ?? [])
    }

    static func remember(failed uids: [String], _ defaults: UserDefaults = .standard) {
        guard !uids.isEmpty else { return }
        defaults.set(Array(failedInputs(defaults).union(uids)).sorted(), forKey: failedInputsKey)
    }
}
