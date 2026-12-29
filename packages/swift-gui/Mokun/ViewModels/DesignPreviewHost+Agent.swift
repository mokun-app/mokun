import WebKit
import MokunGUIKit
import Foundation

/// The page agent's messages as the host receives them.
extension DesignPreviewHost {
    /// A message from the page (untrusted: a page script can post one too).
    func receive(_ message: DesignPreviewAgentMessage) {
        switch message {
        case .ready(let url, let title, _, _):
            let page = target.flatMap { target in
                URL(string: url).flatMap {
                    DesignPreviewRoute.shownPage(of: $0, sessionId: target.sessionId, folder: allowedFolder)
                }
            }
            // The page before this host's load committed: it is about to go.
            if awaitingCommit, let page, page != shown { return }
            isReady = true
            shownTitle = title.isEmpty ? nil : title
            // A page that loaded again has no selection of ours.
            endCollecting()
            guard let page, page != shown else {
                if let shownRef { moments?.painted(openedAt: loadOpenedAt, scope: shownRef) }
                replay()
                compareHooks.ready?()
                return
            }
            // A link opened another page in place: it starts fresh.
            shown = page
            lastScroll = .zero
            pendingScroll = nil
            pendingSlide = nil
            pendingMotionTime = nil
            forgetMotion()
            selection = nil
            textEditing = nil
            isTyping = false
            heldTarget = nil
            savedCSS = nil
            previewCSS = nil
            previewAttributes = nil
            markers = []
            replay()
            onNavigated?(page)
        case .scroll(let point, let share):
            lastScroll = point
            compareHooks.scrolled?(share)
        case .picked(let pick):
            // Only while a mode asked for one.
            guard mode != .none else { return }
            if DesignPickCollecting.keepsMode(pick) {
                collecting = true
                selection = nil
                onCollected?(pick)
                return
            }
            collecting = false
            // A sticky mode outlives the pick.
            if isSticky {
                onPicked?(pick)
                return
            }
            // A plain pick ends the mode; the agent ended its own, the host says so once more to stay in step.
            mode = .none
            send(.setMode(.none))
            onPicked?(pick)
        case .pickRefused(let reason):
            guard mode != .none else { return }
            onPickRefused?(reason)
        case .textEdited(let selector, let text, let runs):
            // Only the element this host asked the page to edit.
            guard textEditing?.selector == selector else { return }
            textEditing = runs.map { DesignTextEditing(selector: selector, runs: $0) } ?? DesignTextEditing(selector: selector, text: text)
            onTextEdited?(selector, text, runs)
        case .textTyping(let selector):
            guard textEditing?.selector == selector else { return }
            isTyping = true
            onTyping?(selector)
        case .textDone(let selector):
            guard textEditing?.selector == selector else { return }
            setTextEditing(nil)
            onTextDone?()
        case .deselected:
            guard isSticky else { return }
            collecting = false
            onDeselected?()
        case .directEdit(let edit):
            onDirectEdit?(edit)
        case .selectionRect(let rect, _):
            selectionRect = rect
            // The page's last outlined element left while collecting: the collection is over.
            if collecting, rect == nil { endCollecting() }
        case .escape:
            // A sticky mode stays: Esc takes the selection, and with none it is the owner's Esc.
            if isSticky {
                if selection != nil || collecting { collecting = false; onDeselected?() } else { onPageEscape?() }
                return
            }
            // Esc ended the mode in the page; with no mode on it is the page's Esc, left alone.
            guard mode != .none else {
                onPageEscape?()
                return
            }
            mode = .none
            collecting = false
            onEscape?()
        case .zoomKey(let key):
            zoomKey(key)
        case .historyKey(let step):
            _ = historyKey(step)
        case .pageKey(let letter):
            pageKey(letter)
        case .deck(let index, let total):
            // The page before this host's load committed is about to go.
            guard !awaitingCommit else { return }
            let position = DesignDeckPosition(index: index, total: total)
            deckPosition = position
            onDeck?(position)
        case .motion(let state):
            guard !awaitingCommit else { return }
            adoptMotion(state)
        }
    }
}

/// The page agent's content world. The DOM is shared with the page, its
/// JavaScript globals and message handlers are not: page script can neither
/// reach the agent nor post as it (pick, ready, escape …). The agent is the
/// embedded copy of the runtime's bundle; the copy the route injects into the
/// page's own world finds no handler there and does nothing.
@MainActor
enum DesignPreviewAgentWorld {
    static let world = WKContentWorld.world(name: "mokun.design-preview-agent")

    static func install(in configuration: WKWebViewConfiguration, handler: WKScriptMessageHandler) {
        let controller = configuration.userContentController
        controller.add(handler, contentWorld: world, name: designPreviewAgentChannel)
        controller.addUserScript(WKUserScript(
            source: designPreviewAgentSource, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: world
        ))
    }

    static func remove(from controller: WKUserContentController) {
        controller.removeScriptMessageHandler(forName: designPreviewAgentChannel, contentWorld: world)
    }
}
