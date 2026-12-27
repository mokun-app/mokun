import MokunGUIKit
import Foundation

/// Why the sheet opened: show what the agent did, or go to an address.
enum BrowserPaneRequest: Equatable {
    case show(BrowserPaneTarget)
    case navigate(String)

    /// The navigation that carries the request out; a show without a tab only opens the sheet.
    var navigation: [String: Any]? {
        switch self {
        case .show(let target):
            return target.tabId.map { ["action": "selectTab", "tabId": $0] }
        case .navigate(let address):
            return ["url": address]
        }
    }

    static func == (lhs: BrowserPaneRequest, rhs: BrowserPaneRequest) -> Bool {
        switch (lhs, rhs) {
        case (.show(let a), .show(let b)): return a == b
        case (.navigate(let a), .navigate(let b)): return a == b
        default: return false
        }
    }
}

extension TurnStepSnapshot {
    /// A later step of a folded stretch: the card of the stretch's first step draws it.
    var isFoldedBrowserStep: Bool { browser?.foldedInto != nil }
}

/// The steps a rail draws: a finished step folded into a card goes, a running one stays so its
/// live line still shows.
func droppingFoldedBrowserSteps(_ steps: [TurnStepSnapshot]) -> [TurnStepSnapshot] {
    steps.filter { !$0.isFoldedBrowserStep || $0.phase == .running || $0.phase == .pending }
}

/// What a tapped chat link does.
enum ChatLinkRoute: Equatable {
    case openInPane(String)
    case system

    /// An http(s) link on one of this chat's dev origins opens in the pane; everything else keeps
    /// the system's behavior.
    static func decide(url: URL, isDevOrigin: Bool) -> ChatLinkRoute {
        guard isWebLink(url), isDevOrigin else { return .system }
        return .openInPane(url.absoluteString)
    }

    static func isWebLink(_ url: URL) -> Bool {
        let scheme = url.scheme?.lowercased()
        return (scheme == "http" || scheme == "https") && url.host?.isEmpty == false
    }
}

/// Reply of `browserPaneDevOrigins` for one address; a refusal reads as "not a dev origin".
func parseDevOriginAnswer(_ data: Data) -> Bool {
    struct Result: Decodable {
        let success: Bool?
        let isDevOrigin: Bool?
    }
    struct Reply: Decodable { let result: Result? }
    guard let result = (try? JSONDecoder().decode(Reply.self, from: data))?.result,
          result.success != false else { return false }
    return result.isDevOrigin == true
}

extension CompanionAPI {
    func isBrowserPaneDevOrigin(_ url: URL, sessionId: String) async -> Bool {
        guard let reply = await rawAction(
            "browserPaneDevOrigins", params: ["url": url.absoluteString], sessionId: sessionId
        ) else { return false }
        return parseDevOriginAnswer(reply.data)
    }
}
