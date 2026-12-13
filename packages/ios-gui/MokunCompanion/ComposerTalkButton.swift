import SwiftUI

/// The composer's "Speak" control: a neutral round button (the waveform) beside dictation that starts
/// talk mode. It is only drawn where talk can start (`TalkAvailability`), never as a dead button.
struct ComposerTalkButton: View {
    let side: CGFloat
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "waveform")
                .companionFont(CompanionTheme.chrome(CompanionType.heading))
                .foregroundStyle(CompanionTheme.ink)
                .frame(width: side, height: side)
                .background(Circle().fill(CompanionTheme.panelMuted))
        }
        .buttonStyle(.plain)
        .hitTarget()
        .accessibilityLabel("Speak")
        .accessibilityHint(Text("Talk with Mokun out loud"))
    }
}

/// Whether talk mode can start from here: the Mac serves a voice and this phone can recognize speech.
enum TalkAvailability {
    static func canTalk(status: SpeechStatus?, connected: Bool) -> Bool {
        guard connected, TalkRecognitionSession.isSupported, let status else { return false }
        return status.engines.values.contains { $0.available }
    }
}
