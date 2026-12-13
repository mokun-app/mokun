// Settings/SettingsView+Speech.swift
// The rows of the "Voice" card that talk to the runtime: voice, speed, preview, terms.

import SwiftUI

struct SpeechVoiceRow: View {
    let model: SpeechSettingsModel
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        SettingsRow(title: String(localized: "Voice for answers"), detail: model.loadFailed ? String(localized: "The voices could not be loaded.") : nil) {
            if model.voices.isEmpty {
                Text("Not installed")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
            } else {
                SettingsMenuButton(
                    label: String(localized: "Voice for answers"),
                    selection: Binding(
                        get: { model.voiceId ?? "" },
                        set: { model.select(voiceId: $0.isEmpty ? nil : $0, api: apiService) }
                    ),
                    options: [SettingsSegmentOption(value: "", label: String(localized: "Automatic"))]
                        + model.orderedVoices.map { SettingsSegmentOption(value: $0.id, label: SpeechVoiceLabel.text($0)) },
                    placeholder: String(localized: "Automatic")
                )
            }
        }
    }
}

struct SpeechSpeedRow: View {
    let model: SpeechSettingsModel
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        settingsSegmentedRow(
            String(localized: "Speed"),
            selection: Binding(
                get: { SpeechSpeedOptions.selection(model.speed) },
                set: { model.select(speed: $0, api: apiService) }
            ),
            options: SpeechSpeedOptions.options(current: model.speed)
        )
    }
}

struct SpeechPreviewRow: View {
    let model: SpeechSettingsModel
    @Environment(MokunAPIService.self) private var apiService
    @State private var voice = VoiceService.shared

    private var isPlaying: Bool { voice.speakingMessageId == SpeechSettingsModel.previewMessageId }

    var body: some View {
        SettingsRow(title: String(localized: "Preview")) {
            Button(isPlaying ? String(localized: "Stop") : String(localized: "Play sample")) {
                model.preview(api: apiService, voice: voice)
            }
            .buttonStyle(MokunSecondaryButtonStyle())
            .disabled(model.voices.isEmpty)
        }
    }
}

/// The licence terms of the bundled models, in the app's language (runtime text).
struct SpeechTermsRow: View {
    let model: SpeechSettingsModel
    @State private var showsTerms = false

    var body: some View {
        SettingsRow(title: String(localized: "Terms for bundled models")) {
            Button("Read") { showsTerms = true }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(model.status == nil)
        }
        .mokunSheet(isPresented: $showsTerms) {
            if let terms = model.status?.terms {
                VStack(alignment: .leading, spacing: 16) {
                    Text(terms.title)
                        .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    ScrollView {
                        Text(terms.text)
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    HStack {
                        Spacer(minLength: 0)
                        Button("Close") { showsTerms = false }
                            .buttonStyle(MokunPrimaryButtonStyle())
                            .keyboardShortcut(.defaultAction)
                    }
                    .mokunActionRow()
                }
                .padding(24)
                .frame(width: 480, height: 420)
                .background(MokunTheme.panelBackground)
            }
        }
    }
}
