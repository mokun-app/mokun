import Foundation
import Observation

/// What `browserPaneCompareBefore` came to: the earlier picture of the page against the page now
/// (the answer has the shape of `compareMockupWithApp`; the mockup side is the "before"), or a
/// refusal worded here by its code.
enum BrowserBeforeAfterOutcome: Equatable, Sendable {
    case compared(CanvasCompareOutcome.Compared, beforeAt: Date?, device: String?)
    case failed(String)

    static func decode(_ raw: Any?) -> BrowserBeforeAfterOutcome {
        let fallback = String(localized: "The comparison did not work. Try again.")
        if let result = raw as? [String: Any], result["success"] as? Bool != true {
            return .failed(refusal(code: result["code"] as? String, error: result["error"] as? String) ?? fallback)
        }
        switch CanvasCompareOutcome.decode(raw) {
        case .compared(let compared):
            let dict = raw as? [String: Any]
            let at = (dict?["beforeAt"] as? NSNumber).map { Date(timeIntervalSince1970: $0.doubleValue / 1000) }
            return .compared(compared, beforeAt: at, device: dict?["device"] as? String)
        case .needsConfirmation:
            return .failed(fallback)
        case .failed(let message):
            return .failed(message)
        }
    }

    private static func refusal(code: String?, error: String?) -> String? {
        switch code {
        case "no_baseline": String(localized: "There is no earlier picture of this page yet. One is taken when the agent first changes a file.")
        case "no_page": String(localized: "Open the page first, then compare it with its earlier picture.")
        case "local_only": String(localized: "Before and after works for pages on this computer only.")
        case "compare_failed": String(localized: "The comparison did not work. Try again.")
        default: error.flatMap { $0.isEmpty ? nil : $0 }
        }
    }
}

@MainActor
@Observable
final class BrowserBeforeAfterModel {
    enum Status: Equatable {
        case idle
        case running
        case failed(String)
        case done(CanvasCompareOutcome.Compared, beforeAt: Date?, device: String?)
    }

    private(set) var status: Status = .idle
    /// A newer request wins; an answer to an older one is dropped.
    @ObservationIgnored private var ticket = 0

    func load(client: any BrowserBeforeAfterClient, sessionId: String?) async {
        ticket += 1
        let mine = ticket
        status = .running
        let outcome = BrowserBeforeAfterOutcome.decode(await client.browserPaneCompareBefore(sessionId: sessionId))
        guard mine == ticket else { return }
        switch outcome {
        case .compared(let compared, let at, let device): status = .done(compared, beforeAt: at, device: device)
        case .failed(let message): status = .failed(message)
        }
    }

    func reset() {
        ticket += 1
        status = .idle
    }
}
