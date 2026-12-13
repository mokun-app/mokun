import SwiftUI

/// How views inside one chat column reach that column's composer: send a
/// message, fill its draft, or add files to it. The chat view owns one relay and provides it
/// through the environment, the composer registers its handlers on it — so a
/// follow-up chip in one window never reaches another window's composer.
@MainActor
final class ComposerCommandRelay {
    nonisolated init() {}

    var sendHandler: ((String) -> Void)?
    var prefillHandler: ((String) -> Void)?
    var attachHandler: (([URL]) -> Void)?
    var pickFileHandler: (() -> Void)?

    func send(_ text: String) { sendHandler?(text) }

    /// Replaces the draft with `text` and puts the caret in the composer.
    func prefill(_ text: String) {
        prefillHandler?(text)
        NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
    }

    /// Attaches existing files through the composer's one attachment path.
    func attach(_ urls: [URL]) { attachHandler?(urls) }

    /// Opens the composer's file picker, as the add menu's "Attach" does.
    func pickFile() { pickFileHandler?() }
}

extension EnvironmentValues {
    /// Nil outside a chat column: there is no composer to reach.
    @Entry var composerCommands: ComposerCommandRelay? = nil
}
