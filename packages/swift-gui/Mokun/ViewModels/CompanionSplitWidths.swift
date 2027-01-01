import SwiftUI

/// The widths the user dragged the companion columns to, each with the room chat and companion shared
/// then: with less room (an inspector beside them) the companion yields by share (`MainShellLayout`).
@MainActor @Observable
final class CompanionSplitWidths {
    struct Chosen: Equatable {
        var width: Double
        /// Nil for a width stored without its room: it is taken as it is.
        var room: Double?
    }

    private var chosen: [ShellCompanion: Chosen] = [:]
    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        for companion in [ShellCompanion.canvas, .editor, .browser, .changes] {
            guard let key = Self.key(companion), defaults.object(forKey: key) != nil else { continue }
            let room = defaults.double(forKey: MokunDefaultsKey.splitRoom(key))
            chosen[companion] = Chosen(width: defaults.double(forKey: key), room: room > 0 ? room : nil)
        }
    }

    func chosen(for companion: ShellCompanion) -> Chosen? { chosen[companion] }

    /// Starts at the width on screen, so a first drag never jumps.
    func binding(_ companion: ShellCompanion, in layout: MainShellLayout) -> Binding<Double> {
        Binding(
            get: { Double(layout.companion.companionWidth) },
            set: { self.choose(Chosen(width: $0, room: Double(layout.middleWidth)), for: companion) }
        )
    }

    private func choose(_ value: Chosen, for companion: ShellCompanion) {
        guard let key = Self.key(companion), chosen[companion] != value else { return }
        chosen[companion] = value
        defaults.set(value.width, forKey: key)
        defaults.set(value.room, forKey: MokunDefaultsKey.splitRoom(key))
    }

    private static func key(_ companion: ShellCompanion) -> String? {
        switch companion {
        case .canvas: MokunDefaultsKey.chatCanvasSplitWidth
        case .editor: MokunDefaultsKey.workspaceEditorSplitWidth
        case .browser: MokunDefaultsKey.browserSplitWidth
        case .changes: MokunDefaultsKey.changesSplitWidth
        case .none: nil
        }
    }
}
