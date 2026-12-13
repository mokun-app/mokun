import SwiftUI

/// Which composer a surface shows. The standard chat composer carries
/// every control; a design project's chat is slim — Attach, the design's
/// system, the model, thinking level, context meter and Send — because its tools, folder and
/// approvals come from the design project itself. Design code sets it with `.environment(\.composerProfile, .design)`;
/// the toolbar gates its controls on it (`ChatInputToolbar`).
enum ComposerProfile: Equatable {
    case standard
    case design

    /// The empty composer's prompt for this profile; nil keeps the surface's own.
    var placeholder: String? {
        switch self {
        case .standard: return nil
        case .design: return String(localized: "Describe a change…")
        }
    }
}

extension EnvironmentValues {
    @Entry var composerProfile: ComposerProfile = .standard
}
