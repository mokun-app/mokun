// Settings/UpdatesSettingsRow.swift
// "Check for updates automatically". Layout only; AppUpdateModel owns the state.

import SwiftUI

struct UpdatesSettingsRow: View {
    @Environment(AppUpdateModel.self) private var updates

    var body: some View {
        SettingsToggleRow(
            title: SettingsRowLabel.automaticUpdates.title,
            detail: String(localized: "Mokun looks for a new version once a day and asks before it installs one."),
            isOn: Binding(get: { updates.automaticChecks }, set: { updates.setAutomaticChecks($0) })
        )
    }
}
