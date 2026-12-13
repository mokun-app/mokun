// Chat/TalkDock.swift
// Talk mode's controls, where the composer sits: the round buttons on top, one quiet line of
// pills below (listening language, voice, speed and the chat's model pick) and the disclosure
// that the voice is synthetic. All of it centered on the composer column.

import SwiftUI

private enum TalkDockMetrics {
    static let roundButton: CGFloat = 52
}

struct TalkDock<ModelPick: View>: View {
    let talk: TalkModeController
    @ViewBuilder let modelPick: () -> ModelPick

    var body: some View {
        VStack(spacing: 14) {
            controls
            pills
            Text("Synthetic voice")
                .font(MokunType.chrome(MokunType.sectionLabel))
                .foregroundStyle(MokunTheme.inkMuted)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
    }

    /// "Type instead": the spoken conversation ends and the composer takes over.
    private func typeInstead() {
        talk.stop()
        NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
    }

    private var controls: some View {
        HStack(spacing: 14) {
            roundButton(
                symbol: talk.isMuted ? "mic.slash" : "mic",
                label: talk.isMuted ? String(localized: "Unmute microphone") : String(localized: "Mute microphone"),
                isActive: talk.isMuted,
                action: talk.toggleMute
            )
            roundButton(symbol: "keyboard", label: String(localized: "Type instead"), isActive: false, action: typeInstead)
            Button(String(localized: "End")) { talk.stop() }
                .buttonStyle(MokunPrimaryButtonStyle(size: .hero))
                .keyboardShortcut(.cancelAction)
        }
    }

    private var pills: some View {
        HStack(spacing: 4) {
            languagePill
            voicePill
            TalkMenu(
                label: String(localized: "Speaking speed"),
                selection: Binding(get: { SpeechSpeedOptions.selection(talk.speed) }, set: { talk.selectSpeed($0) }),
                options: SpeechSpeedOptions.options(current: talk.speed),
                placeholder: SpeechSpeedOptions.label(1),
                symbol: "speedometer"
            )
            modelPick()
        }
        .animation(MokunMotion.standard, value: talk.languages.isEmpty)
    }

    @ViewBuilder
    private var voicePill: some View {
        let voices = SpeechVoiceLabel.voices(talk.voices, speaking: talk.locale)
        if voices.count > 1 {
            TalkMenu(
                label: String(localized: "Voice for answers"),
                selection: Binding(
                    get: { talk.selectedVoiceId ?? "" },
                    set: { talk.selectVoice($0.isEmpty ? nil : $0) }
                ),
                options: [SettingsSegmentOption(value: "", label: String(localized: "Automatic"))]
                    + voices.map { SettingsSegmentOption(value: $0.id, label: SpeechVoiceLabel.text($0)) },
                placeholder: String(localized: "Automatic"),
                symbol: "waveform"
            )
        }
    }

    @ViewBuilder
    private var languagePill: some View {
        if !talk.languages.isEmpty {
            TalkMenu(
                label: String(localized: "Listening language"),
                selection: Binding(
                    get: { talk.languageSelection },
                    set: { talk.selectLanguage($0, voice: VoiceService.shared) }
                ),
                options: [SettingsSegmentOption(value: VoiceService.dictationLanguageAuto, label: String(localized: "Automatic"))]
                    + talk.languageMenu.map { SettingsSegmentOption(value: $0, label: TalkModeController.languageName($0)) },
                placeholder: talk.locale,
                symbol: "globe"
            )
        }
    }

    private func roundButton(symbol: String, label: String, isActive: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(MokunType.glyph(MokunIconSize.prominent, weight: .medium))
                .contentTransition(.symbolEffect(.replace))
                .accessibilityHidden(true)
                .animation(MokunMotion.fadeStep, value: symbol)
        }
        .buttonStyle(MokunIconButtonStyle(
            size: TalkDockMetrics.roundButton, cornerRadius: TalkDockMetrics.roundButton / 2, isActive: isActive
        ))
        .background(Circle().fill(MokunTheme.panelMuted))
        .help(label)
        .accessibilityLabel(label)
    }
}

/// A menu pill in the style of the composer's model chip, so the four read as one line.
struct TalkMenu<Value: Hashable>: View {
    let label: String
    @Binding var selection: Value
    let options: [SettingsSegmentOption<Value>]
    let placeholder: String
    var symbol: String? = nil

    var body: some View {
        MokunMenuButton {
            ForEach(options) { option in
                Button { selection = option.value } label: {
                    if selection == option.value {
                        Label(option.label, systemImage: "checkmark")
                    } else {
                        Text(option.label)
                    }
                }
            }
        } label: {
            HStack(spacing: 6) {
                if let symbol {
                    Image(systemName: symbol)
                        .font(MokunType.glyph(MokunIconSize.inline, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                }
                Text(selectedLabel)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Image(systemName: "chevron.up.chevron.down")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            }
            .font(MokunType.chrome(MokunType.caption, weight: .semibold))
            .foregroundStyle(MokunTheme.inkSecondary)
            .padding(.horizontal, 8)
            .frame(height: MokunControlSize.regularIcon)
            .modifier(ComposerToolbarHoverFill(cornerRadius: MokunRadius.control))
            .contentShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
        }
        .fixedSize()
        .help(label)
        .accessibilityLabel(label)
        .accessibilityValue(selectedLabel)
    }

    private var selectedLabel: String {
        options.first(where: { $0.value == selection })?.label ?? placeholder
    }
}
