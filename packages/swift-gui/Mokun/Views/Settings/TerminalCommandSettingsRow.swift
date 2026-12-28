// Settings/TerminalCommandSettingsRow.swift
// The switch for the `mokun` command in every terminal. Layout only; TerminalCommandModel owns the state.

import SwiftUI

struct TerminalCommandSettingsRow: View {
    @State private var model: TerminalCommandModel

    init(model: TerminalCommandModel = TerminalCommandModel()) {
        _model = State(initialValue: model)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            SettingsToggleRow(
                title: SettingsRowLabel.terminalCommand.title,
                detail: String(localized: "Opens Mokun in the current folder, in any terminal. macOS asks for your password when you change this."),
                isOn: Binding(get: { model.status == .on }, set: { model.setEnabled($0) }),
                isEnabled: model.status == .on || model.status == .off
            )
            if let note = model.note {
                Text(note)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
        }
        .onAppear { model.refresh() }
    }
}
