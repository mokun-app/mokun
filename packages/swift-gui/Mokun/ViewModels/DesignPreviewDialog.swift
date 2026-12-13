// DesignPreviewDialog.swift
// A dialog a design page opened in the native preview (`alert`, `confirm`,
// `prompt` through `WKUIDelegate`). The page's script waits until WebKit's
// completion handler runs, and it must run exactly once: every answer —
// a button, Esc, the page going away — goes through `answer`, and only the
// first one counts. The view that hosts the preview shows it with the shared
// alert card (`designPreviewDialogs`); `DesignPreviewHost` holds the one that is up.

import Foundation
import Observation

@MainActor
@Observable
final class DesignPreviewDialog: Identifiable {
    enum Kind: Equatable {
        case alert, confirm, prompt
    }

    let id = UUID()
    let kind: Kind
    let message: String
    /// The page's title (the dialog's subtitle).
    let pageTitle: String
    /// The prompt's field, starting at the page's default text.
    var text: String

    @ObservationIgnored private var reply: ((_ accepted: Bool, _ text: String?) -> Void)?

    init(
        kind: Kind,
        message: String,
        defaultText: String? = nil,
        pageTitle: String,
        reply: @escaping (_ accepted: Bool, _ text: String?) -> Void
    ) {
        self.kind = kind
        self.message = message
        self.pageTitle = pageTitle
        text = defaultText ?? ""
        self.reply = reply
    }

    /// WebKit raises when a completion handler is never called: a dialog released
    /// unanswered still answers (Cancel).
    isolated deinit { dismiss() }

    var isAnswered: Bool { reply == nil }

    /// The user's answer; a prompt answers with its field. Later answers do nothing.
    func answer(accept: Bool) {
        guard let reply else { return }
        self.reply = nil
        reply(accept, kind == .prompt && accept ? text : nil)
    }

    /// Esc, a closed sheet or a page that went away: Cancel (an alert just closes).
    func dismiss() {
        answer(accept: false)
    }
}
