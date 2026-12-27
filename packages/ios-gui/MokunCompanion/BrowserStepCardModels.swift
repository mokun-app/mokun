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

/// What one finished `browser` rail step says about the page (runtime `BrowserStepFacts`). Decodes
/// leniently: a reshaped part reads as absent, never as a dropped step.
struct BrowserStepFacts: Codable, Hashable {
    var label: String? = nil
    var url: String? = nil
    var tabId: String? = nil
    var foldedInto: String? = nil
    var card: BrowserStepCard? = nil

    private enum CodingKeys: String, CodingKey { case label, url, tabId, foldedInto, card }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        label = try? c.decodeIfPresent(String.self, forKey: .label)
        url = try? c.decodeIfPresent(String.self, forKey: .url)
        tabId = try? c.decodeIfPresent(String.self, forKey: .tabId)
        foldedInto = try? c.decodeIfPresent(String.self, forKey: .foldedInto)
        card = try? c.decodeIfPresent(BrowserStepCard.self, forKey: .card)
    }
}

/// The step card of one stretch of browser calls; the first step of the stretch carries it.
struct BrowserStepCard: Codable, Hashable {
    struct Step: Codable, Hashable {
        let stepId: String
        let label: String
        let phase: PresentationPhase
    }

    let stepIds: [String]
    let phase: PresentationPhase
    let count: Int
    let host: String?
    let title: String
    let steps: [Step]
    let show: BrowserPaneTarget?
}

/// Where "show in the browser pane" goes: the tab `tabId`, else the open tab on `url`.
struct BrowserPaneTarget: Codable, Hashable {
    let url: String
    var tabId: String? = nil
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
