import SwiftUI

struct SettingsKeyboardPane: View {
    @Environment(MokunAppState.self) private var appState
    @AppStorage(MokunDefaultsKey.hotkeyRevision) private var hotkeyRevision: Int = MokunDefaultsKey.Default.hotkeyRevision
    @State private var conflictMessage: String?
    @State private var refreshTick = 0

    var body: some View {
        let _ = refreshTick
        settingsSection(String(localized: "Shortcuts")) {
            if let conflictMessage {
                Label(conflictMessage, systemImage: "exclamationmark.triangle.fill")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.danger)
            }

            ForEach(MokunHotKeyID.allCases) { id in
                SettingsRow(title: id.title) {
                    HStack(spacing: 8) {
                        HotKeyRecorderButton(
                            id: id,
                            onCommitted: { _ in
                                conflictMessage = nil
                                hotkeyRevision += 1
                                refreshTick += 1
                                appState.showToast(String(localized: "Shortcut updated"), isError: false)
                            },
                            onConflict: { message in
                                conflictMessage = message
                            }
                        )
                        Button("Reset") {
                            UserDefaults.standard.removeObject(forKey: id.defaultsKey)
                            conflictMessage = nil
                            hotkeyRevision += 1
                            refreshTick += 1
                        }
                        .buttonStyle(MokunSecondaryButtonStyle())
                    }
                }
            }
            settingsNote(String(localized: "System edit shortcuts (Cut, Copy, Paste, Undo) stay reserved and cannot be remapped."))
        }

        settingsSection(String(localized: "Defaults")) {
            SettingsRow(title: String(localized: "Reset all shortcuts"), detail: String(localized: "Every shortcut goes back to how Mokun ships.")) {
                Button("Reset all shortcuts") {
                    MokunHotKeys.resetAll()
                    conflictMessage = nil
                    hotkeyRevision += 1
                    refreshTick += 1
                    appState.showToast(String(localized: "Keyboard shortcuts reset"), isError: false)
                }
                .buttonStyle(MokunSecondaryButtonStyle())
            }
        }
    }
}
