// Settings/LoginItemSettingsRow.swift
// "Open Mokun at login" (off by default) with the System Settings hand-off
// when macOS wants the user's approval. Layout only; LoginItemModel owns the state.

import SwiftUI

struct LoginItemSettingsRow: View {
    /// What sits under the switch: Settings says what it is for, the agent editor says why a schedule needs it.
    var detail = String(localized: "Starts Mokun in the menu bar when you log in, so automations with a schedule run even before you open a window.")
    /// The app's one model; a view without it (a preview) reads the system on its own.
    @Environment(LoginItemModel.self) private var shared: LoginItemModel?
    @State private var local = LoginItemModel()

    private var model: LoginItemModel { shared ?? local }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            SettingsToggleRow(
                title: SettingsRowLabel.openAtLogin.title,
                detail: detail,
                isOn: Binding(get: { model.isOn }, set: { model.setEnabled($0) })
            )
            if model.status == .requiresApproval {
                HStack(spacing: 8) {
                    Text("macOS asks you to allow Mokun under Login Items.")
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    Button("Open login items") { model.openSystemSettings() }
                        .buttonStyle(MokunSecondaryButtonStyle())
                }
            }
            if let error = model.error {
                Text(error)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
            }
        }
        .onAppear { model.refresh() }
    }
}
