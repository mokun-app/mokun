import AVFoundation

/// How the app uses the shared `AVAudioSession`. Read-aloud only plays; talk mode also records, with
/// the system's echo cancellation (`.voiceChat`), so it needs the play-and-record category.
enum SpeechAudioMode: Equatable, Sendable {
    case readAloud
    case talk

    var category: AVAudioSession.Category { self == .readAloud ? .playback : .playAndRecord }
    var mode: AVAudioSession.Mode { self == .readAloud ? .spokenAudio : .voiceChat }
    var options: AVAudioSession.CategoryOptions {
        switch self {
        // Dictation leaves the session record-only and the default category obeys the silent switch:
        // either way the voice would play into nothing. Other audio ducks while the voice speaks.
        case .readAloud: [.duckOthers]
        case .talk: [.defaultToSpeaker, .allowBluetoothHFP]
        }
    }
}

/// Owns the audio session for the voice features. The player's engine must be (re)started after a mode
/// switch: the input and output formats change with the category, and the engine posts
/// `AVAudioEngineConfigurationChange`, which `SpeechLocalPlayer` answers by restarting.
@MainActor
enum SpeechAudioSession {
    private(set) static var current: SpeechAudioMode?

    /// Puts the session in `mode` and activates it; switching between modes is allowed while active.
    static func activate(_ mode: SpeechAudioMode) throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(mode.category, mode: mode.mode, options: mode.options)
        try session.setActive(true)
        current = mode
    }

    /// Hands the audio back to other apps.
    static func deactivate() {
        guard current != nil else { return }
        current = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
