import SwiftUI

extension SettingsView {
    // MARK: - Active tools

    @ViewBuilder
    func activeToolsSection(_ s: AppSettings) -> some View {
        ActiveToolsSettingsSections(switches: s.activeToolSwitches) { tool, on in
            updateSettings { current in
                current.activeToolSwitches = ActiveToolsSettingsModel.switching(tool, on: on, in: current.activeToolSwitches)
            }
        }
    }
}

/// Settings › Active tools: the token total in a headerless card (titled like the
/// pane), then one card per catalog group with a switch per chat tool.
struct ActiveToolsSettingsSections: View {
    /// The edited switches, the base of the next save.
    let switches: ActiveToolSwitches
    let onSwitch: (ActiveTool, Bool) -> Void
    @Environment(MokunAPIService.self) private var api
    @State private var model = ActiveToolsSettingsModel()

    var body: some View {
        Group {
            if let groups = model.groups {
                if let on = model.catalog?.tokensOn, let all = model.catalog?.tokensAll {
                    totalsSection(on: on, all: all)
                }
                ForEach(groups) { group in
                    settingsSection(ActiveToolsSettingsModel.groupTitle(group)) {
                        ForEach(group.tools) { tool in
                            SettingsToggleRow(
                                title: tool.name,
                                detail: String(localized: "\(tool.tokens) tokens"),
                                isOn: Binding(
                                    get: { model.isOn(tool) },
                                    set: {
                                        model.hold([tool], on: $0)
                                        onSwitch(tool, $0)
                                    }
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
        // Read again once a switch is saved: the cached settings change only then.
        .task(id: api.cachedSettings(forProjectRoot: api.projectScopeRoot)?.activeToolSwitches) { model.load(api) }
        .onDisappear { model.cancelPendingWork() }
    }

    private func totalsSection(on: Int, all: Int) -> some View {
        settingsSection(SettingsCategory.activeTools.title) {
            SettingsRow(
                title: String(localized: "Sent with every chat", comment: "Settings › Active tools: schema tokens of the tools that are on")
            ) {
                Text(String(localized: "\(ActiveToolsSettingsModel.thousandsOfTokens(on)) of \(ActiveToolsSettingsModel.thousandsOfTokens(all))"))
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .monospacedDigit()
            }
        }
    }
}
