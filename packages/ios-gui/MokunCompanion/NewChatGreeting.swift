import MokunGUIKit
import SwiftUI

/// The line an empty chat greets with: drawn once per visit from the welcome pools of the Mac and
/// Tauri clients, so a fresh chat reads the same on every client.
struct NewChatGreeting: View {
    @State private var line: String

    init(isCode: Bool, now: Date = Date()) {
        _line = State(initialValue: WelcomeGreetings.pick(surface: isCode ? .code : .chat, now: now))
    }

    var body: some View {
        Text(line)
            .companionFont(CompanionTheme.prose(CompanionType.panelTitle, weight: .semibold))
            .foregroundStyle(CompanionTheme.ink)
            .multilineTextAlignment(.center)
            .padding(.horizontal, CompanionSpace.s24)
    }
}
