import SwiftUI

extension SettingsView {
    // MARK: - Active tools

    @ViewBuilder
    func activeToolsSection(_ s: AppSettings) -> some View {
        ActiveToolsSettingsSections(disabled: s.chatDisabledTools) { name, on in
            updateSettings { current in
                current.chatDisabledTools = ActiveToolsSettingsModel.switching(name, on: on, in: current.chatDisabledTools)
            }
        }
    }
}

/// Settings › Active tools: the token total in a headerless card (titled like the
/// pane), then one card per catalog group with a switch per chat tool.
struct ActiveToolsSettingsSections: View {
    let disabled: [String]
    let onSwitch: (String, Bool) -> Void
    @Environment(MokunAPIService.self) private var api
    @State private var model = ActiveToolsSettingsModel()

    var body: some View {
        Group {
            if let groups = model.groups {
                let totals = ActiveToolsSettingsModel.tokenTotals(groups, disabled: disabled)
                settingsSection(SettingsCategory.activeTools.title) {
                    SettingsRow(
                        title: String(localized: "Sent with every chat", comment: "Settings › Active tools: schema tokens of the tools that are on")
                    ) {
                        Text(String(localized: "\(ActiveToolsSettingsModel.thousandsOfTokens(totals.on)) of \(ActiveToolsSettingsModel.thousandsOfTokens(totals.all))"))
                            .font(MokunType.chrome(MokunType.body))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .monospacedDigit()
                    }
                }
                ForEach(groups) { group in
                    settingsSection(ActiveToolsSettingsModel.groupTitle(group)) {
                        ForEach(group.tools) { tool in
                            SettingsToggleRow(
                                title: tool.name,
                                detail: String(localized: "\(tool.tokens) tokens"),
                                isOn: Binding(
                                    get: { !disabled.contains(tool.name) },
                                    set: { onSwitch(tool.name, $0) }
                                )
                            )
                        }
                    }
                }
            } else if let failure = model.failure {
                settingsSection(SettingsCategory.activeTools.title) { settingsNote(failure) }
            } else {
                MokunSpinner()
            }
        }
        .task { model.load(api) }
        .onDisappear { model.cancelPendingWork() }
    }
}
