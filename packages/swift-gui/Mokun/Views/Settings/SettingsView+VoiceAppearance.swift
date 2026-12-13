import SwiftUI
import MokunGUIKit

extension SettingsView {
    /// The pick this launch resolved its localization from; a new pick applies at the next launch.
    static let launchUiLanguageChoice = UiLanguageChoice.current()

    // MARK: - Voice

    @ViewBuilder
    var voiceSection: some View {
        settingsSection(String(localized: "Dictation")) {
            settingsMenuRow(
                SettingsRowLabel.microphone.title,
                detail: VoiceService.dictationInputRouteLabel(selection: dictationAudioDeviceId, devices: dictationInputDevices),
                selection: dictationInputDeviceBinding,
                options: dictationInputOptions,
                icon: dictationInputIcon
            )
            settingsMenuRow(
                SettingsRowLabel.language.title,
                detail: VoiceService.dictationLanguageLabel(selection: dictationLanguage, languages: dictationLanguages),
                selection: dictationLanguageBinding,
                options: dictationLanguageOptions,
                icon: { _ in "character.bubble" }
            )
        }
        .task { await reloadVoiceDevices() }

        settingsSection(String(localized: "Speech output")) {
            SpeechVoiceRow(model: speechSettings)
            SpeechSpeedRow(model: speechSettings)
            SpeechPreviewRow(model: speechSettings)
            settingsMenuRow(
                SettingsRowLabel.output.title,
                detail: VoiceService.readAloudRouteLabel(selection: readAloudAudioDeviceId, devices: speechOutputDevices),
                selection: speechOutputDeviceBinding,
                options: speechOutputOptions,
                icon: speechOutputIcon
            )
            SettingsRow(
                title: String(localized: "Audio devices"),
                detail: isLoadingVoiceDevices ? String(localized: "Looking for microphones and speakers…") : nil
            ) {
                Button("Refresh") {
                    Task { await reloadVoiceDevices() }
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(isLoadingVoiceDevices)
            }
            SpeechTermsRow(model: speechSettings)
        }
        .task { await speechSettings.load(api: apiService) }
    }

    @ViewBuilder
    func appearanceSection(_: AppSettings) -> some View {
        settingsSection(String(localized: "Appearance")) {
            settingsSegmentedRow(SettingsRowLabel.theme.title, selection: appearanceBinding, options: SettingsOptionCatalog.appearanceOptions)
            settingsPickerRow(
                SettingsRowLabel.language.title,
                detail: uiLanguageChoice == Self.launchUiLanguageChoice
                    ? nil
                    : String(localized: "Mokun switches to the new language when it restarts."),
                selection: Binding(
                    get: { uiLanguageChoice },
                    set: { choice in
                        UiLanguageChoice.store(choice)
                        uiLanguageChoice = choice
                    }
                ),
                options: SettingsOptionCatalog.uiLanguageOptions
            )
            settingsStepperRow(
                SettingsRowLabel.textSize.title,
                value: Binding(
                    get: { Int(chatFontSize.rounded()) },
                    set: { chatFontSize = Double($0) }
                ),
                range: ChatTextSize.pointRange,
                format: { String(localized: "\($0) pt", comment: "Text size in points") }
            )
            SettingsToggleRow(
                title: SettingsRowLabel.tokenUsage.title,
                detail: String(localized: "Shows how many tokens a message used, under the composer."),
                isOn: binding(\.showTokenCounts)
            )
            settingsSegmentedRow(
                SettingsRowLabel.answersAppear.title,
                selection: binding(\.chatStreamRevealMode),
                options: SettingsOptionCatalog.streamRevealOptions
            )
            settingsSegmentedRow(
                SettingsRowLabel.toolSteps.title,
                selection: Binding(
                    get: { chatToolDensityRaw },
                    set: { chatToolDensityRaw = $0 }
                ),
                options: SettingsOptionCatalog.toolDensityOptions
            )
            SettingsToggleRow(
                title: SettingsRowLabel.deskPet.title,
                detail: String(localized: "A little coffee cup beside the composer that reacts to what the agent is doing."),
                isOn: binding(\.companionPetEnabled)
            )
            SettingsToggleRow(
                title: SettingsRowLabel.placesOnline.title,
                detail: String(localized: "Shows a map for places in answers. Place names are sent to OpenStreetMap (Windows, Linux) or Apple Maps (Mac)."),
                isOn: binding(\.mapLookupOnline)
            )
        }
    }

    var speechOutputDeviceBinding: Binding<String> {
        Binding(
            get: { readAloudAudioDeviceId },
            set: { readAloudAudioDeviceId = $0 }
        )
    }

    var dictationInputDeviceBinding: Binding<String> {
        Binding(
            get: { dictationAudioDeviceId },
            set: { dictationAudioDeviceId = $0 }
        )
    }

    var dictationLanguageBinding: Binding<String> {
        Binding(
            get: { dictationLanguage },
            set: { dictationLanguage = $0 }
        )
    }

    var dictationLanguageOptions: [(value: String, label: String)] {
        [(VoiceService.dictationLanguageAuto, String(localized: "Automatic (Mac preferred language)"))]
            + dictationLanguages.map { ($0.id, $0.name) }
    }

    var dictationInputOptions: [(value: String, label: String)] {
        [
            (VoiceService.dictationAudioDeviceAuto, String(localized: "Automatic (prefer physical microphone)")),
            (VoiceService.dictationAudioDeviceSystemDefault, String(localized: "Current macOS default"))
        ] + dictationInputDevices.map { ($0.id, $0.menuLabel) }
    }

    func dictationInputIcon(_ value: String) -> String {
        if value == VoiceService.dictationAudioDeviceAuto { return "wand.and.stars" }
        if value == VoiceService.dictationAudioDeviceSystemDefault { return "mic" }
        guard let device = dictationInputDevices.first(where: { $0.id == value }) else { return "mic" }
        switch device.transport {
        case .continuity: return "iphone"
        case .virtual: return "waveform.path.ecg"
        case .bluetooth: return "headphones"
        default: return "mic.fill"
        }
    }

    var speechOutputOptions: [(value: String, label: String)] {
        [
            (VoiceService.readAloudAudioDeviceAuto, String(localized: "Current macOS default"))
        ]
            + speechOutputDevices.map { ($0.id, $0.menuLabel) }
    }

    func speechOutputIcon(_ value: String) -> String {
        if value == VoiceService.readAloudAudioDeviceAuto { return "wand.and.stars" }
        guard let device = speechOutputDevices.first(where: { $0.id == value }) else {
            return "speaker.wave.2"
        }
        switch device.transport {
        case .bluetooth: return "headphones"
        case .airPlay: return "airplayaudio"
        case .display: return "display"
        case .virtual: return "waveform.path.ecg"
        case .builtIn: return "speaker.wave.2"
        default: return "hifispeaker.2"
        }
    }
}
