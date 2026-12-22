import SwiftUI

/// How the voices read in a picker: the engine's voice code plus the language(s) it speaks.
enum SpeechVoiceLabel {
    /// A voice that speaks more languages than this reads as "multilingual".
    /// @provenance design
    private static let multilingualThreshold = 3

    static func text(_ voice: SpeechVoice) -> String { "\(voice.name) · \(languages(of: voice))" }

    static func languages(of voice: SpeechVoice) -> String {
        if voice.languages.count > multilingualThreshold { return String(localized: "Multilingual") }
        return voice.languages.map { Locale.current.localizedString(forLanguageCode: $0) ?? $0 }.joined(separator: ", ")
    }

    /// Multilingual voices first, then the single-language ones.
    static func ordered(_ voices: [SpeechVoice]) -> [SpeechVoice] {
        voices.sorted { lhs, rhs in
            lhs.languages.count != rhs.languages.count ? lhs.languages.count > rhs.languages.count : lhs.id < rhs.id
        }
    }

    /// The speeds the picker offers; the Mac clamps to 0.5...2. The stored speed joins them when it lies between.
    static func speeds(current: Double) -> [Double] {
        let grid: [Double] = [0.8, 1, 1.2, 1.5]
        return grid.contains { abs($0 - current) < 0.005 } ? grid : (grid + [current]).sorted()
    }

    static func speedLabel(_ speed: Double) -> String {
        speed.formatted(.number.precision(.fractionLength(0...2))) + "×"
    }
}

/// Voice, speed, the downloaded voices and the terms of the models. The voice and speed are the Mac's
/// settings, so every client speaks alike; the downloaded models are this phone's.
struct SettingsVoicePage: View {
    @EnvironmentObject private var speech: CompanionSpeech
    @EnvironmentObject private var models: SpeechModelStore
    @EnvironmentObject private var api: CompanionAPI
    @State private var confirmingRemoval = false

    var body: some View {
        Form {
            Section {
                if let status = speech.status, !status.voices.isEmpty {
                    voicePicker(status)
                    speedPicker(status)
                } else {
                    Text(speech.status == nil
                        ? String(localized: "The voices could not be loaded.")
                        : String(localized: "The voices are not available right now."))
                        .companionFont(CompanionTheme.chrome(CompanionType.body))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .settingsRow()
                }
            }
            if models.diskBytes > 0 {
                Section { downloadedRow }
            }
            Section {
                if let terms = speech.status?.terms {
                    NavigationLink {
                        SpeechTermsPage(terms: terms)
                    } label: {
                        SettingsLabel(String(localized: "Terms for bundled models"), systemImage: "doc.text")
                    }
                    .settingsRow()
                }
            }
        }
        .scrollContentBackground(.hidden)
        .companionGroundBackground()
        .navigationTitle("Voice")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            models.refresh()
            await speech.refreshStatus(api: api)
        }
        .confirmationDialog("Remove the downloaded voices?", isPresented: $confirmingRemoval, titleVisibility: .visible) {
            Button("Remove", role: .destructive) { speech.removeDownloadedVoices() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("They download again from your \(api.hostKind.name) the next time something is read aloud.")
        }
    }

    private func voicePicker(_ status: SpeechStatus) -> some View {
        Picker(selection: Binding(
            get: { status.settings.voiceId ?? "" },
            set: { chosen in save(voiceId: chosen.isEmpty ? nil : chosen, speed: status.settings.speed) }
        )) {
            Text("Automatic").tag("")
            ForEach(SpeechVoiceLabel.ordered(status.voices)) { voice in
                Text(SpeechVoiceLabel.text(voice)).tag(voice.id)
            }
        } label: {
            SettingsLabel(String(localized: "Voice for answers"), systemImage: "waveform")
        }
        .pickerStyle(.menu)
        .settingsRow()
    }

    private func speedPicker(_ status: SpeechStatus) -> some View {
        Picker(selection: Binding(
            get: { status.settings.speed },
            set: { save(voiceId: status.settings.voiceId, speed: $0) }
        )) {
            ForEach(SpeechVoiceLabel.speeds(current: status.settings.speed), id: \.self) { speed in
                Text(SpeechVoiceLabel.speedLabel(speed)).tag(speed)
            }
        } label: {
            SettingsLabel(String(localized: "Speed"), systemImage: "gauge.with.needle")
        }
        .pickerStyle(.menu)
        .settingsRow()
    }

    private var downloadedRow: some View {
        HStack(spacing: CompanionSpace.s12) {
            SettingsLabel(String(localized: "Downloaded voices"), systemImage: "arrow.down.circle")
            Spacer(minLength: 0)
            Text(SpeechByteCount.text(models.diskBytes))
                .companionFont(CompanionTheme.chrome(CompanionType.body))
                .foregroundStyle(CompanionTheme.inkMuted)
            Button("Remove", role: .destructive) { confirmingRemoval = true }
                .buttonStyle(.borderless)
        }
        .settingsRow()
    }

    private func save(voiceId: String?, speed: Double) {
        Task { await speech.setPreferences(voiceId: voiceId, speed: speed, api: api) }
    }
}

/// The licence terms of the bundled models, in the app's language (the Mac's text).
private struct SpeechTermsPage: View {
    let terms: SpeechTerms

    var body: some View {
        ScrollView {
            Text(terms.text)
                .companionFont(CompanionTheme.chrome(CompanionType.label))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(CompanionSpace.s20)
        }
        .companionGroundBackground()
        .navigationTitle(terms.title)
        .navigationBarTitleDisplayMode(.inline)
    }
}
