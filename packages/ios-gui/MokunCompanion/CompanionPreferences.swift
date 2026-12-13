import SwiftUI

/// The choices the phone keeps for itself. The Mac's settings stay on the Mac: the companion tier reads them
/// (`getSettings`) and never writes them, so everything the phone's Settings change lives here.
enum CompanionPreferenceKey {
    static let appearance = "appearance"
    static let haptics = "hapticsEnabled"
    static let notifications = "notificationLevelOnPhone"
    static let chatTextSize = "chatProseSize"
}

/// Light, dark or whatever the phone is set to.
enum AppearancePreference: String, CaseIterable, Identifiable {
    case system, light, dark

    var id: String { rawValue }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }

    var title: String {
        switch self {
        case .system: return String(localized: "System")
        case .light: return String(localized: "Light")
        case .dark: return String(localized: "Dark")
        }
    }
}

/// Which notifications this phone posts: the Mac's level, or one of its own.
enum NotificationPreference: String, CaseIterable, Identifiable {
    case followComputer = "computer", all, important, off

    var id: String { rawValue }

    /// The stored choice; a missing or unknown value follows the computer.
    static var stored: NotificationPreference {
        UserDefaults.standard.string(forKey: CompanionPreferenceKey.notifications).flatMap(Self.init(rawValue:))
            ?? .followComputer
    }

    /// The level the planner applies, given the computer's own `notificationLevel` setting.
    func level(computerSetting: String?) -> CompanionNotificationLevel {
        switch self {
        case .followComputer: return CompanionNotificationLevel(setting: computerSetting)
        case .all: return .all
        case .important: return .important
        case .off: return .off
        }
    }
}

extension CompanionNotificationLevel {
    var title: String {
        switch self {
        case .all: return String(localized: "All")
        case .important: return String(localized: "Important")
        case .off: return String(localized: "Off")
        }
    }
}

/// The chat's reading size: the body font of answers and previews.
enum ChatTextSize {
    /// @provenance design
    static let standard: Double = 17
    /// @provenance design
    static let range: ClosedRange<Double> = 14...22
}
