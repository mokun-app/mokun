// Chat/ComposerStart.swift
// The composer before a chat exists. A start page (a project's home, the Code start page) puts its
// `ComposerStartTarget` into the environment; the one `ChatInputView` under it then stages text and
// attachments locally and hands them to `target.start` instead of sending into the displayed chat.

import SwiftUI

/// A file the composer holds for a chat that does not exist yet. It is uploaded into the new chat.
struct ComposerStagedAttachment: Equatable {
    let path: String
    let label: String
    /// The app's own temp file behind a paste; removed once the chat started or the chip is removed.
    let ownedTemporaryFile: URL?
}

/// The model the composer picked for the chat to come; applied to that chat once it exists.
struct ComposerStartModelChoice: Equatable {
    let provider: String
    let model: String
}

struct ComposerStartRequest {
    let text: String
    let attachments: [ComposerStagedAttachment]
    /// Picks made in the composer, held until the chat exists (a pick never touches a chat that is open).
    var model: ComposerStartModelChoice?
    var thinkingMode: String?
    var commandHint: ComposerCommandHint?
    /// Non-nil starts the chat in a worktree of its own on this branch (empty: the runtime names it).
    var worktreeBranch: String?
}

struct ComposerStartTarget {
    /// The empty field's prompt.
    var placeholder: String
    /// Non-nil turns sending off (the page says why through its own chip).
    var disabledReason: String?
    var isBusy = false
    /// Shown first in the context strip, ahead of the attachments (the Code start page's folder chip).
    var accessory: AnyView?
    /// The code folder the chat works in, so it may start in a worktree of its own; nil offers none.
    var worktreeSource: String?
    /// "Choose working folder…" in the "+" menu; nil where the page has no folder to choose.
    var chooseFolder: (() -> Void)?
    /// Opens the chat with the request; false when it did not start (the composer keeps its content).
    var start: @MainActor (ComposerStartRequest) async -> Bool
}

extension EnvironmentValues {
    @Entry var composerStart: ComposerStartTarget?
}
