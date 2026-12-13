import SwiftUI

/// Presents talk mode over a chat and ends it with everything that makes it meaningless: the screen
/// leaving, the chat changing, the app going to the background (the microphone and the Mac's stream do
/// not outlive the foreground).
struct TalkModeHost: ViewModifier {
    @ObservedObject var talk: TalkModeController
    let sessionId: String
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        content
            .fullScreenCover(isPresented: Binding(get: { talk.presentsStage }, set: { if !$0 { talk.stop() } })) {
                TalkScreen(talk: talk, sessionId: sessionId)
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .background { talk.stop() }
            }
            .onChange(of: sessionId) { _, _ in talk.stop() }
    }
}

extension View {
    func talkMode(_ talk: TalkModeController, sessionId: String) -> some View {
        modifier(TalkModeHost(talk: talk, sessionId: sessionId))
    }
}

/// The full-screen talk surface: the stage over the chat's background, the controls where the composer sat.
private struct TalkScreen: View {
    @ObservedObject var talk: TalkModeController
    let sessionId: String

    var body: some View {
        VStack(spacing: CompanionSpace.s0) {
            TalkModeView(talk: talk, sessionId: sessionId)
            TalkDock(talk: talk, onTypeInstead: { talk.stop() })
        }
        .background(CompanionTheme.windowBackground.ignoresSafeArea())
        .speechPrompts()
        .onDisappear { talk.stop() }
    }
}
