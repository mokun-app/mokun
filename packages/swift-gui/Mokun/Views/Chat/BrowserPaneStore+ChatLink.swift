import MokunGUIKit
import Foundation

/// How the chat reaches the pane: the app shell installs these, the chat views call them. Same
/// pattern as `ChatLinkOpenPolicy.localFileRouter` — the views hold no pane store themselves.
@MainActor
enum BrowserPaneChatRouter {
    /// The runtime's answer whether an http(s) link is on one of this chat's dev origins.
    static var isDevOrigin: ((URL) async -> Bool)?
    /// Opens a dev-origin link in the pane.
    static var openInPane: ((URL) -> Void)?
    /// "Show in the pane" of a step card.
    static var show: ((BrowserStepCard.Target?) -> Void)?
}

extension BrowserPaneStore {
    /// Reveals the pane for the chat and puts the card's page in front: its tab, else the open tab
    /// on the same page; with neither the pane only opens.
    func show(_ target: BrowserStepCard.Target?, tabs: [BrowserPaneTab], sessionId: String?) {
        open(sessionId: sessionId)
        guard let target, case .selectTab(let id) = BrowserShowTarget.resolve(target, tabs: tabs) else { return }
        navigate(action: "selectTab", tabId: id, sessionId: sessionId)
    }

    /// A chat link on a dev origin: the tab already on that page, else a new tab.
    func openLink(_ url: URL, tabs: [BrowserPaneTab], sessionId: String?) {
        open(sessionId: sessionId)
        let target = BrowserStepCard.Target(url: url.absoluteString)
        switch BrowserShowTarget.resolve(target, tabs: tabs) {
        case .selectTab(let id): navigate(action: "selectTab", tabId: id, sessionId: sessionId)
        case .reveal: navigate(url: url.absoluteString, action: "newTab", sessionId: sessionId)
        }
    }
}
