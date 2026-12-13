import SwiftUI

/// Privacy pane — app-wide facts. What a project remembers or learns is set
/// per project in the project group (Memory).
struct SettingsPrivacyPane: View {
    /// A real project is open: its own memory is what the button opens; otherwise the Memory & search page.
    var hasProject = true
    var onOpenProjectPane: (CustomizePane) -> Void
    var onOpenAppManagement: () -> Void

    var body: some View {
        settingsSection(String(localized: "On this Mac")) {
            fact(
                SettingsRowLabel.localFirst.title,
                detail: String(localized: "Chats, memories and project files stay on this Mac. Provider API keys are stored in the macOS Keychain, not in project JSON.")
            )
            fact(String(localized: "No Mokun cloud account required"))
            fact(String(localized: "Cloud LLM providers only receive what you send in that chat"))
            fact(
                SettingsRowLabel.noUsageReporting.title,
                detail: String(localized: "The code index (CodeGraph) runs with its usage reporting turned off. Token and progress numbers in the app are computed on this Mac and never sent anywhere.")
            )
        }

        settingsSection(String(localized: "Per project"), subtitle: String(localized: "What Mokun remembers is decided per project.")) {
            SettingsRow(title: String(localized: "Memory"), detail: String(localized: "Lasting facts and preferences across chats.")) {
                Button(Self.memoryButtonTitle(hasProject: hasProject)) { onOpenProjectPane(.memory) }
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
        }

        settingsSection(String(localized: "Web pages")) {
            SettingsRow(
                title: SettingsRowLabel.bundledBrowser.title,
                detail: String(localized: "To read web pages, Mokun uses its own bundled browser — not your Chrome. If macOS shows a notice about it, allow Mokun under Privacy & Security › App Management.")
            ) {
                Button("Open App Management settings", action: onOpenAppManagement)
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
        }
    }

    static func memoryButtonTitle(hasProject: Bool) -> String {
        hasProject
            ? String(localized: "Memory for this project…")
            : String(localized: "Memory & search…")
    }

    private func fact(_ title: String, detail: String? = nil) -> some View {
        SettingsRow(title: title, detail: detail) {
            MokunSymbolImage(name: "checkmark.circle", pointSize: MokunIconSize.toolbar, weight: .medium)
                .foregroundStyle(MokunTheme.success)
                .accessibilityHidden(true)
        }
    }
}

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
