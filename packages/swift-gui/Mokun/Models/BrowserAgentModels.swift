import CoreGraphics
import Foundation

/// A box in the page's viewport CSS px (runtime `BrowserPaneRegion`); a point target has no size.
struct BrowserPaneRegion: Codable, Hashable, Sendable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double

    var cgRect: CGRect { CGRect(x: x, y: y, width: width, height: height) }
}

/// What the agent does to its target (runtime `BrowserPaneIntentVerb`).
enum BrowserAgentVerb: String, Sendable {
    case click, type, hover, drag, scroll, select
}

/// `BrowserPaneState.agentIntent`: the verb and where it lands, published before the action runs.
struct BrowserPaneAgentIntent: Codable, Hashable, Sendable {
    struct Step: Codable, Hashable, Sendable {
        /// 1-based.
        let index: Int
        let total: Int
    }

    /// Rises with every intent; a client plays each seq once.
    let seq: Int
    /// The wire word; a verb this client does not know reads as `hover`.
    let verb: String
    let rect: BrowserPaneRegion
    /// `drag`: where the pointer is carried to.
    var to: BrowserPaneRegion? = nil
    /// Only where the runtime knows the total (a batch, an Ablauf replay).
    var step: Step? = nil
    /// How long ago it was published by the runtime's clock when the state was built.
    var ageMs: Double = 0
    var tabId: String? = nil

    var kind: BrowserAgentVerb { BrowserAgentVerb(rawValue: verb) ?? .hover }

    /// Equality that ignores the age, which changes with every read.
    var withoutAge: BrowserPaneAgentIntent {
        BrowserPaneAgentIntent(seq: seq, verb: verb, rect: rect, to: to, step: step, ageMs: 0, tabId: tabId)
    }
}
