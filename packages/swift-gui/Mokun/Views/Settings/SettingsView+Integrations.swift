import MokunGUIKit
import SwiftUI
import AppKit

extension SettingsView {
    // MARK: - Chats & Attachments

    @ViewBuilder
    func chatsSection(_ s: AppSettings) -> some View {
        settingsSection(String(localized: "Chats & attachments")) {
            SettingsRow(
                title: SettingsRowLabel.chatFolder.title,
                detail: customSessionFolder(s) ?? String(localized: "Mokun's default location. Chats are always saved.")
            ) {
                HStack(spacing: 8) {
                    if customSessionFolder(s) != nil {
                        Button("Use default") { setSessionFolder(nil) }
                            .buttonStyle(MokunSecondaryButtonStyle())
                    }
                    Button("Choose…") { chooseSessionFolder() }
                        .buttonStyle(MokunSecondaryButtonStyle())
                }
            }
            settingsNote(String(localized: "A new folder is used after Mokun restarts."))
            settingsStepperRow(
                SettingsRowLabel.largestImage.title,
                detail: String(localized: "Larger images are scaled down before they are sent to the model."),
                value: binding(\.maxImageSizeMb),
                range: 1...20,
                format: { String(localized: "\($0) MB", comment: "Image size limit in megabytes") }
            )
            SettingsToggleRow(
                title: SettingsRowLabel.designEverywhere.title,
                detail: String(localized: "Decks, documents and pages made in a chat with a cloud model follow the Design tab's guidance. Local models keep the lighter guidance, measured just as good and faster."),
                isOn: binding(\.designEverywhere)
            )
            DefaultDesignSystemRow(current: s.defaultDesignSystem.flatMap { $0.isEmpty ? nil : $0 }) { id in
                updateSettings { $0.defaultDesignSystem = id }
            }
        }
    }

    // MARK: - General

    @ViewBuilder
    func generalSection(_ s: AppSettings) -> some View {
        settingsSection(String(localized: "General")) {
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
            settingsSegmentedRow(
                SettingsRowLabel.notifications.title,
                detail: String(localized: "Important: a chat needs you, or a run failed or stopped before finishing. All: also when a response is ready."),
                selection: binding(\.notificationLevel),
                options: SettingsOptionCatalog.notificationLevelOptions
            )
            LoginItemSettingsRow()
            TerminalCommandSettingsRow()
        }
        settingsSection(String(localized: "Updates")) {
            UpdatesSettingsRow()
        }
        settingsSection(String(localized: "Welcome")) {
            SettingsRow(
                title: SettingsRowLabel.showWelcome.title,
                detail: String(localized: "Replays the first-launch tour. Changes no settings.")
            ) {
                Button("Show") {
                    appState.dismissModal()
                    appState.isOnboardingPresented = true
                }
                .buttonStyle(MokunSecondaryButtonStyle())
            }
        }
    }

    /// The runtime only reads `sessionPath` while `sessionAutoSave` is on;
    /// saving itself always happens.
    func customSessionFolder(_ s: AppSettings) -> String? {
        let path = s.sessionPath.trimmingCharacters(in: .whitespacesAndNewlines)
        return s.sessionAutoSave && !path.isEmpty ? path : nil
    }

    func setSessionFolder(_ path: String?) {
        updateSettings { current in
            current.sessionPath = path ?? ""
            current.sessionAutoSave = path != nil
        }
    }

    func chooseSessionFolder() {
        if let url = MokunFolderPicker.choose(prompt: String(localized: "Use folder"), canCreateDirectories: true) {
            setSessionFolder(url.path)
        }
    }
}
