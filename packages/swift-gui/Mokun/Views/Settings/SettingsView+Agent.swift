import SwiftUI

extension SettingsView {
    // MARK: - Context

    @ViewBuilder
    func contextSection(_ s: AppSettings) -> some View {
        settingsSection(String(localized: "Context")) {
            SettingsToggleRow(
                title: SettingsRowLabel.matchModelContext.title,
                detail: String(localized: "Uses the context size the server reports for the active model. Turn off to set a fixed limit below."),
                isOn: binding(\.autoDetectContextLength)
            )
            settingsStepperRow(
                SettingsRowLabel.contextSize.title,
                value: binding(\.maxContextTokens),
                range: 32_768...262_144,
                step: 8_192,
                format: { "\($0 / 1024)k" }
            )
            .disabled(s.autoDetectContextLength)
            .opacity(s.autoDetectContextLength ? 0.55 : 1)
            settingsStepperRow(
                SettingsRowLabel.answerRoom.title,
                detail: String(localized: "When a chat gets close to the limit, older messages are summarized so the conversation can go on."),
                value: binding(\.safetyBufferPercent),
                range: 5...30,
                step: 5,
                format: { "\($0)%" }
            )
            settingsNote(String(localized: "The model and its thinking level are picked in the composer."))
        }
    }
}
