import Foundation

/// Where "show in the browser pane" goes: the tab `tabId`, else the open tab on `url`.
public struct BrowserPaneTarget: Codable, Hashable, Sendable {
    public let url: String
    public var tabId: String?

    public init(url: String, tabId: String? = nil) {
        self.url = url
        self.tabId = tabId
    }
}

/// What the runtime says about one `browser` rail step (`browser-step-card.ts`): the page it ended
/// on, its picture and, once the call belongs to a stretch of browser calls, the card the stretch
/// is drawn as. The first step of a stretch carries `card`, the later ones `foldedInto`.
public struct BrowserStepFacts: Codable, Hashable, Sendable {
    public var url: String?
    public var tabId: String?
    public var image: String?
    public var foldedInto: String?
    public var card: BrowserStepCard?

    public init(
        url: String? = nil, tabId: String? = nil, image: String? = nil, foldedInto: String? = nil,
        card: BrowserStepCard? = nil
    ) {
        self.url = url
        self.tabId = tabId
        self.image = image
        self.foldedInto = foldedInto
        self.card = card
    }

    private enum CodingKeys: String, CodingKey { case url, tabId, image, foldedInto, card }

    /// A reshaped part reads as absent, never as a dropped step.
    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        url = c.lenient(String.self, .url)
        tabId = c.lenient(String.self, .tabId)
        image = c.lenient(String.self, .image)
        foldedInto = c.lenient(String.self, .foldedInto)
        card = c.lenient(BrowserStepCard.self, .card)
    }
}

/// One stretch of browser calls as a single card; every text arrives localized.
public struct BrowserStepCard: Codable, Hashable, Sendable {
    public struct Step: Codable, Hashable, Identifiable, Sendable {
        public let stepId: String
        public let label: String
        public let phase: PresentationPhase
        public var id: String { stepId }

        public init(stepId: String, label: String, phase: PresentationPhase) {
            self.stepId = stepId
            self.label = label
            self.phase = phase
        }
    }

    public typealias Target = BrowserPaneTarget

    public var stepIds: [String]
    public let phase: PresentationPhase
    public let count: Int
    public var host: String?
    public let title: String
    public var steps: [Step]
    public var show: Target?
    /// The user's own browser the steps ran in ("Microsoft Edge"); nil for the browser pane.
    public var ownBrowser: String?
    public var image: String?

    public var isRunning: Bool { phase == .running || phase == .pending }

    public init(
        phase: PresentationPhase, count: Int, title: String, host: String? = nil, steps: [Step] = [],
        show: Target? = nil, ownBrowser: String? = nil, image: String? = nil
    ) {
        self.stepIds = steps.map(\.stepId)
        self.phase = phase
        self.count = count
        self.host = host
        self.title = title
        self.steps = steps
        self.show = show
        self.ownBrowser = ownBrowser
        self.image = image
    }

    /// A card from a newer runtime with a field gone must not take the whole rail with it.
    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        stepIds = try c.decodeIfPresent([String].self, forKey: .stepIds) ?? []
        phase = try c.decodeIfPresent(PresentationPhase.self, forKey: .phase) ?? .completed
        count = try c.decodeIfPresent(Int.self, forKey: .count) ?? stepIds.count
        host = try c.decodeIfPresent(String.self, forKey: .host)
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
        steps = try c.decodeIfPresent([Step].self, forKey: .steps) ?? []
        show = c.lenient(Target.self, .show)
        ownBrowser = try c.decodeIfPresent(String.self, forKey: .ownBrowser)
        image = try c.decodeIfPresent(String.self, forKey: .image)
    }

    /// A stretch of one call stays the ordinary row.
    public var drawsAsCard: Bool { count >= 2 && !steps.isEmpty }

    /// The pane has no picture of the user's own browser: its window shows only a screenshot.
    public var showsWindow: Bool { ownBrowser == nil || image != nil }
}
