import AVFoundation

/// Talk mode records on the engine that plays: echo cancellation needs the microphone and the speaker
/// on one voice-processing unit, so the player's engine also owns the input.
extension SpeechLocalPlayer {
    /// Turns voice processing (echo cancellation, noise suppression) on for the input node and returns
    /// the format the microphone will deliver. After the player graph is wired and before the engine
    /// starts; throws when the unit refuses the route or the microphone reports no usable format.
    func enableCapture(voiceProcessing: Bool) throws -> AVAudioFormat {
        prepare()
        if voiceProcessing { try engine.inputNode.setVoiceProcessingEnabled(true) }
        let format = engine.inputNode.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw TalkRecognitionError.unavailable }
        return format
    }

    /// Hands every microphone buffer to `onBuffer` (on the audio render thread).
    func installCaptureTap(format: AVAudioFormat, onBuffer: @escaping @Sendable (AVAudioPCMBuffer) -> Void) {
        guard !capturing else { return }
        capturing = true
        engine.inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { @Sendable buffer, _ in onBuffer(buffer) }
    }
}
