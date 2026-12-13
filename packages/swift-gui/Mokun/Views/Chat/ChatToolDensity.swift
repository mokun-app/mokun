import SwiftUI

/// How much of the agent's tool activity the rail shows.
///
/// A long agent turn can bury the answer under dozens of tool rows. Rather than
/// hard-coding one density and having every view re-decide what "too much"
/// means, the choice lives here and each rail view reads it once.
enum ChatToolDensity: String, CaseIterable, Identifiable {
    /// Collapsed headers only — no inline diff/read/web previews on expand.
    case compact
    /// Collapsed headers, full previews when a group is expanded. (Default.)
    case standard
    /// Groups start expanded, previews included.
    case detailed

    var id: String { rawValue }

    var label: String {
        switch self {
        case .compact: return String(localized: "Compact")
        case .standard: return String(localized: "Standard")
        case .detailed: return String(localized: "Detailed")
        }
    }

    /// Tool groups open on first render.
    var expandsGroupsByDefault: Bool { self == .detailed }

    /// Expanded rows may render diff / read / web preview bodies.
    var showsInlinePreviews: Bool { self != .compact }

    static func current(_ raw: String) -> ChatToolDensity {
        ChatToolDensity(rawValue: raw) ?? .standard
    }
}

private struct ChatToolDensityKey: EnvironmentKey {
    static let defaultValue: ChatToolDensity = .standard
}

extension EnvironmentValues {
    var chatToolDensity: ChatToolDensity {
        get { self[ChatToolDensityKey.self] }
        set { self[ChatToolDensityKey.self] = newValue }
    }
}
