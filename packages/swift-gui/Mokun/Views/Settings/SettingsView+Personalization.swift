// Views/Settings/SettingsView+Personalization.swift
// Settings › Personalization: the controls of onboarding steps 4 and 5, saved
// through the Settings view model like every other pane.

import SwiftUI

extension SettingsView {
    @ViewBuilder
    func personalizationSection(_ s: AppSettings) -> some View {
        let values = Binding(
            get: { PersonalizationValues(settings: self.settings ?? s) },
            set: { new in self.updateSettings { new.apply(to: &$0) } }
        )
        settingsSection(String(localized: "Answer style")) {
            personalizationStyleRows(values)
            terseAnswersRow
        }
        PersonalizationPreviewCard(values: values.wrappedValue)
        settingsSection(String(localized: "About you")) {
            personalizationTextRows(values)
        }
    }

    private var terseAnswersRow: some View {
        settingsSegmentedRow(
            SettingsRowLabel.terseAnswers.title,
            selection: binding(\.cavemanLevel),
            options: SettingsOptionCatalog.cavemanOptions,
            infoTitle: String(localized: "Terse answers (caveman mode)"),
            infoSections: [
                (title: String(localized: "Lite"), body: String(localized: "Drops filler words and pleasantries.")),
                (title: String(localized: "Full"), body: String(localized: "Short sentences, only what matters.")),
                (title: String(localized: "Ultra"), body: String(localized: "Telegraph style — as few words as possible."))
            ]
        )
    }
}
