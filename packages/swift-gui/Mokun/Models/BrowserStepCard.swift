import Foundation
import MokunGUIKit

enum BrowserStepFold {
    /// The steps without the browser calls a card already shows. A step only hides when its card's
    /// carrier is among `steps`, so a rail cut in the middle of a stretch never loses calls.
    static func hidingFolded(_ steps: [TurnStepSnapshot]) -> [TurnStepSnapshot] {
        guard steps.contains(where: { $0.browser?.foldedInto != nil }) else { return steps }
        let carriers = Set(steps.compactMap { $0.browser?.card != nil ? $0.id : nil })
        return steps.filter { step in
            guard let carrier = step.browser?.foldedInto else { return true }
            return !carriers.contains(carrier)
        }
    }
}

/// What "show in the pane" does with the pane's open tabs.
enum BrowserShowTarget: Equatable {
    case selectTab(String)
    /// No open tab matches: the pane is only revealed.
    case reveal

    /// The tab with `tabId` if open, else the open tab on the same origin and path (the card's address
    /// has its token values redacted, so the query is not compared), else only reveal.
    static func resolve(_ target: BrowserStepCard.Target, tabs: [BrowserPaneTab]) -> BrowserShowTarget {
        if let id = target.tabId, tabs.contains(where: { $0.id == id }) { return .selectTab(id) }
        guard let wanted = BrowserServerBadge.page(of: target.url) else { return .reveal }
        let match = tabs.first { $0.active && BrowserServerBadge.page(of: $0.url) == wanted }
            ?? tabs.first { BrowserServerBadge.page(of: $0.url) == wanted }
        return match.map { .selectTab($0.id) } ?? .reveal
    }
}

/// What the chat card says about a browser stretch: the page it ended on and where in the run it is. The
/// page's own title comes from the pane's open tab on that page; the card holds only its address.
enum BrowserCardPresentation {
    /// The page title when the pane still has the page open, else the host.
    static func title(_ card: BrowserStepCard, tabs: [BrowserPaneTab]) -> String {
        pageTitle(card, tabs: tabs) ?? host(of: card) ?? card.ownBrowser ?? String(localized: "Browser")
    }

    /// The line under the window: what neither the header nor the address strip says already.
    static func heading(_ card: BrowserStepCard, tabs: [BrowserPaneTab]) -> String? {
        guard card.showsWindow else { return host(of: card) }
        guard let title = pageTitle(card, tabs: tabs), title != host(of: card), title != address(card, title: "") else { return nil }
        return title
    }

    private static func pageTitle(_ card: BrowserStepCard, tabs: [BrowserPaneTab]) -> String? {
        guard let target = card.show,
              case .selectTab(let id) = BrowserShowTarget.resolve(target, tabs: tabs),
              let title = tabs.first(where: { $0.id == id })?.title.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty
        else { return nil }
        return title
    }

    /// Host and path under the title; once the host is the title, only the path (nil when the page is the root).
    static func address(_ card: BrowserStepCard, title: String) -> String? {
        guard let host = host(of: card) else { return nil }
        let path = card.show.flatMap { URLComponents(string: $0.url)?.path } ?? ""
        let trimmed = path == "/" ? "" : path
        if title == host { return trimmed.isEmpty ? nil : trimmed }
        return host + trimmed
    }

    private static func host(of card: BrowserStepCard) -> String? {
        if let host = card.host, !host.isEmpty { return host }
        guard let url = card.show.flatMap({ URLComponents(string: $0.url) }), let host = url.host, !host.isEmpty else { return nil }
        return url.port.map { "\(host):\($0)" } ?? host
    }

    enum Outcome: Equatable {
        case running(step: String?)
        case finished
        case failed
        case ended
    }

    static func outcome(_ card: BrowserStepCard) -> Outcome {
        if card.isRunning { return .running(step: currentStep(card)) }
        switch card.phase {
        case .failed: return .failed
        case .cancelled: return .ended
        default: return .finished
        }
    }

    /// The step in progress, else the last one; the runtime writes its labels in lower case.
    static func currentStep(_ card: BrowserStepCard) -> String? {
        let live = card.steps.last { $0.phase == .running || $0.phase == .pending } ?? card.steps.last
        return live.map { sentence($0.label) }
    }

    /// A step label as the start of a line.
    static func sentence(_ label: String) -> String {
        guard let first = label.first else { return label }
        return first.uppercased() + label.dropFirst()
    }
}
