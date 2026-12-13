import SwiftUI
import UserNotifications

/// The phone's settings: the computer it talks to, its notifications, how it looks and feels, and about. Only
/// choices the phone keeps for itself are here (`CompanionPreferences`); the model and tools are picked per chat.
struct SettingsView: View {
    @EnvironmentObject private var hostStore: HostStore
    @EnvironmentObject private var api: CompanionAPI
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage(CompanionPreferenceKey.appearance) private var appearance: AppearancePreference = .system
    @AppStorage(CompanionPreferenceKey.haptics) private var haptics = true
    @AppStorage(CompanionPreferenceKey.notifications) private var notifications: NotificationPreference = .followComputer
    @AppStorage(CompanionPreferenceKey.chatTextSize) private var chatTextSize = ChatTextSize.standard
    /// iOS refuses this app's notifications: the level choice alone would not bring any back.
    @State private var notificationsDenied = false
    /// The system has not been asked yet: the first message or this row raises the prompt.
    @State private var notificationsUndetermined = false

    var body: some View {
        NavigationStack {
            Form {
                computerSection
                notificationSection
                generalSection
                aboutSection
            }
            .scrollContentBackground(.hidden)
            .companionGroundBackground()
            .tint(CompanionTheme.ink)
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .task(id: scenePhase) { await readNotificationPermission() }
        }
    }

    // MARK: - Sections

    private var computerSection: some View {
        Section {
            NavigationLink {
                SettingsComputersPage()
            } label: {
                SettingsComputerSummary(host: hostStore.selectedHost)
            }
            .settingsRow()
        }
    }

    private var notificationSection: some View {
        Section {
            Picker(selection: $notifications) {
                ForEach(NotificationPreference.allCases) { choice in
                    Text(title(of: choice)).tag(choice)
                }
            } label: {
                SettingsLabel(String(localized: "Notifications"), systemImage: "bell.badge")
            }
            .pickerStyle(.menu)
            .settingsRow()
            if notificationsUndetermined {
                Button {
                    Task {
                        await CompanionNotifier.requestPermissionIfUndetermined()
                        await readNotificationPermission()
                    }
                } label: {
                    SettingsLabel(String(localized: "Allow notifications"), systemImage: "bell")
                }
                .settingsRow()
            }
            if notificationsDenied {
                Button {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) {
                        UIApplication.shared.open(url)
                    }
                } label: {
                    SettingsLabel(String(localized: "Allow notifications in iOS Settings"), systemImage: "exclamationmark.circle")
                }
                .settingsRow()
            }
        } footer: {
            Text("Notifications arrive while this iPhone is connected to your \(api.hostKind.name).")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkMuted)
        }
    }

    private var generalSection: some View {
        Section {
            Picker(selection: $appearance) {
                ForEach(AppearancePreference.allCases) { choice in
                    Text(choice.title).tag(choice)
                }
            } label: {
                SettingsLabel(String(localized: "Appearance"), systemImage: "circle.lefthalf.filled")
            }
            .pickerStyle(.menu)
            .settingsRow()
            NavigationLink {
                SettingsTextSizePage()
            } label: {
                LabeledContent {
                    Text("\(Int(chatTextSize)) pt")
                        .companionFont(CompanionTheme.chrome(CompanionType.body))
                        .foregroundStyle(CompanionTheme.inkMuted)
                } label: {
                    SettingsLabel(String(localized: "Chat text size"), systemImage: "textformat.size")
                }
            }
            .settingsRow()
            Toggle(isOn: $haptics) {
                SettingsLabel(String(localized: "Haptic feedback"), systemImage: "iphone.radiowaves.left.and.right")
            }
            .settingsRow()
            NavigationLink {
                SettingsVoicePage()
            } label: {
                SettingsLabel(String(localized: "Voice"), systemImage: "speaker.wave.2")
            }
            .settingsRow()
        } header: {
            SettingsSectionHeader(String(localized: "General"))
        }
    }

    private var aboutSection: some View {
        Section {
            LabeledContent {
                Text(Self.appVersion)
                    .companionFont(CompanionTheme.chrome(CompanionType.body))
                    .foregroundStyle(CompanionTheme.inkMuted)
            } label: {
                SettingsLabel(String(localized: "Version"), systemImage: "info.circle")
            }
            .settingsRow()
            NavigationLink {
                OpenSourceLicensesView()
            } label: {
                SettingsLabel(String(localized: "Open-Source Licenses"), systemImage: "doc.text")
            }
            .settingsRow()
        } header: {
            SettingsSectionHeader(String(localized: "About"))
        }
    }

    // MARK: - Helpers

    private func title(of choice: NotificationPreference) -> String {
        switch choice {
        case .followComputer: return String(localized: "Same as your \(api.hostKind.name)")
        case .all: return CompanionNotificationLevel.all.title
        case .important: return CompanionNotificationLevel.important.title
        case .off: return CompanionNotificationLevel.off.title
        }
    }

    private func readNotificationPermission() async {
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        notificationsDenied = settings.authorizationStatus == .denied
        notificationsUndetermined = CompanionNotificationPlanner.shouldAskPermission(settings.authorizationStatus)
    }

    private static var appVersion: String {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0"
        let build = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "1"
        return "\(version) (\(build))"
    }
}

/// The computer row at the top of Settings: which computer, and whether the phone reaches it.
private struct SettingsComputerSummary: View {
    let host: CompanionHost?
    @EnvironmentObject private var api: CompanionAPI

    var body: some View {
        HStack(spacing: CompanionSpace.s12) {
            Image(systemName: host?.kind.symbol ?? "desktopcomputer")
                .companionFont(CompanionTheme.chrome(CompanionIconSize.title))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .frame(width: CompanionIconSize.display)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(host?.name ?? String(localized: "No computer"))
                    .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(1)
                if host != nil { ConnectionStatusLine() }
            }
        }
        .padding(.vertical, CompanionSpace.s4)
    }
}

/// A dot and the connection's state in words; a failure names its reason.
struct ConnectionStatusLine: View {
    @EnvironmentObject private var api: CompanionAPI

    var body: some View {
        HStack(spacing: CompanionSpace.s6) {
            Circle()
                .fill(color)
                .frame(width: CompanionIconSize.statusDot, height: CompanionIconSize.statusDot)
                .accessibilityHidden(true)
            Text(text)
                .companionFont(CompanionTheme.chrome(CompanionType.label))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .lineLimit(2)
        }
    }

    private var color: Color {
        switch api.status {
        case .connected: return CompanionTheme.success
        case .connecting, .idle: return CompanionTheme.warning
        case .failed: return CompanionTheme.danger
        }
    }

    private var text: String {
        switch api.status {
        case .connected: return String(localized: "Connected")
        case .connecting: return String(localized: "Connecting…")
        case .idle: return String(localized: "Not connected")
        case .failed(let message): return message
        }
    }
}

/// A settings row's title with its symbol, in the app's chrome type.
struct SettingsLabel: View {
    let title: String
    let systemImage: String

    init(_ title: String, systemImage: String) {
        self.title = title
        self.systemImage = systemImage
    }

    var body: some View {
        Label {
            Text(title)
                .companionFont(CompanionTheme.chrome(CompanionType.body))
                .foregroundStyle(CompanionTheme.ink)
        } icon: {
            Image(systemName: systemImage)
                .foregroundStyle(CompanionTheme.inkSecondary)
        }
    }
}

struct SettingsSectionHeader: View {
    let title: String

    init(_ title: String) { self.title = title }

    var body: some View {
        Text(title)
            .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
            .foregroundStyle(CompanionTheme.inkSecondary)
            .textCase(nil)
    }
}

extension View {
    /// A settings row on the app's panel colour.
    func settingsRow() -> some View {
        listRowBackground(CompanionTheme.panelBackground)
    }
}
