import SwiftUI

/// What a start page puts above its lists: the chat composer, centered, with a greeting above it where the
/// page has no project (a project's name is already its title). The composer is the chat's own
/// (`ChatInputView`); `target` tells it where the first message goes.
struct StartComposerBlock: View {
    let target: ComposerStartTarget
    var greets = false

    var body: some View {
        VStack(spacing: 24) {
            if greets { StartGreeting() }
            ChatInputView()
                .environment(\.composerStart, target)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: MokunTheme.composerMaxWidth)
        .frame(maxWidth: .infinity)
    }
}

/// The line above the composer: "Good evening, Alex." with a preferred name (Settings › Personalization),
/// otherwise one playful line that stays for the visit.
struct StartGreeting: View {
    @Environment(MokunAPIService.self) private var apiService
    @State private var playful: String

    /// `surface` is the chat the line opens (the empty Chat conversation skips code-only lines); start pages pass none.
    init(surface: MokunSurfaceMode? = nil) {
        _playful = State(initialValue: WelcomeGreetings.pick(surface: surface))
    }

    var body: some View {
        Text(WelcomeGreetings.greeting(preferredName: apiService.cachedSettings?.preferredName, playful: playful))
            .mokunText(.displayTitle)
            .foregroundStyle(MokunTheme.ink)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .accessibilityAddTraits(.isHeader)
    }
}
