import SwiftUI

/// Everything the voice asks the person: the one-time terms consent before the first read-aloud or talk
/// session, and the yes before a voice of 100 MB or more is downloaded. Attach it once per presentation
/// that can start speech.
extension View {
    /// `enabled` is false while another presentation (talk mode's screen) shows the same prompts.
    func speechPrompts(enabled: Bool = true) -> some View { modifier(SpeechPromptsModifier(enabled: enabled)) }
}

private struct SpeechPromptsModifier: ViewModifier {
    let enabled: Bool
    @EnvironmentObject private var speech: CompanionSpeech
    @EnvironmentObject private var api: CompanionAPI

    func body(content: Content) -> some View {
        content
            .sheet(
                item: Binding(get: { enabled ? speech.consentRequest : nil }, set: { if $0 == nil, enabled { speech.answerConsent(false) } })
            ) { request in
                SpeechConsentSheet(request: request, onAccept: { speech.answerConsent(true) }, onCancel: { speech.answerConsent(false) })
                    .presentationDetents([.medium, .large])
            }
            .confirmationDialog(
                "Download the voice?",
                isPresented: Binding(get: { enabled && speech.downloadPrompt != nil }, set: { if !$0, enabled { speech.answerDownload(false) } }),
                titleVisibility: .visible, presenting: speech.downloadPrompt
            ) { _ in
                Button("Download") { speech.answerDownload(true) }
                Button("Cancel", role: .cancel) { speech.answerDownload(false) }
            } message: { prompt in
                Text("The voice (\(SpeechByteCount.text(prompt.bytes))) comes from your \(api.hostKind.name) once and then speaks on this iPhone.")
            }
    }
}

/// The consent before the first read-aloud or talk session: the voice is synthetic and its models come
/// with terms of use. The Mac owns the terms' text and version.
struct SpeechConsentSheet: View {
    let request: SpeechConsentRequest
    let onAccept: () -> Void
    let onCancel: () -> Void
    @State private var showsTerms = false

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: CompanionSpace.s16) {
                Text("The voice is synthetic. Its speech models come with terms of use that apply when you use it.")
                    .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if showsTerms {
                    ScrollView {
                        Text(request.terms.text)
                            .companionFont(CompanionTheme.chrome(CompanionType.label))
                            .foregroundStyle(CompanionTheme.inkSecondary)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                } else {
                    Button("Read terms") { showsTerms = true }
                        .companionFont(CompanionTheme.chrome(CompanionType.body))
                }
                Spacer(minLength: 0)
                Button("Understood", action: onAccept)
                    .buttonStyle(.companionProminent)
                    .frame(maxWidth: .infinity)
            }
            .padding(CompanionSpace.s20)
            .companionGroundBackground()
            .navigationTitle(request.terms.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: onCancel) }
            }
        }
    }
}

/// The chat's one line while a voice downloads: what moved so far, and a way out.
struct SpeechDownloadRow: View {
    @EnvironmentObject private var speech: CompanionSpeech
    @EnvironmentObject private var models: SpeechModelStore

    var body: some View {
        if let activity = models.activity {
            HStack(spacing: CompanionSpace.s8) {
                ProgressView(value: activity.isChecking ? nil : activity.fraction)
                    .progressViewStyle(.linear)
                    .frame(maxWidth: .infinity)
                Text(label(activity))
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .monospacedDigit()
                Button {
                    Haptics.tap()
                    speech.stopReadAloud()
                } label: {
                    Image(systemName: "xmark")
                        .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .semibold))
                        .foregroundStyle(CompanionTheme.inkMuted)
                }
                .hitTarget()
                .accessibilityLabel("Cancel")
            }
        }
    }

    private func label(_ activity: SpeechModelStore.Activity) -> String {
        activity.isChecking
            ? String(localized: "Preparing the voice…")
            : String(localized: "Downloading the voice: \(SpeechByteCount.text(activity.receivedBytes)) of \(SpeechByteCount.text(activity.totalBytes))")
    }
}

/// Sizes the way the system shows them (`12.5 MB`).
enum SpeechByteCount {
    static func text(_ bytes: Int64) -> String {
        ByteCountFormatter.string(fromByteCount: bytes, countStyle: .file)
    }
}
