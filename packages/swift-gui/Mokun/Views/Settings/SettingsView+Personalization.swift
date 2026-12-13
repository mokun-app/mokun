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
        }
        PersonalizationPreviewCard(values: values.wrappedValue)
        settingsSection(String(localized: "About you")) {
            personalizationTextRows(values)
            PersonalizationMemoryRow(values: values)
        }
    }
}
