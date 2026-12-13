import Foundation
import Observation

/// Receives `mokun://agent/run?…` links: asks once per agent whether links may start it,
/// then starts the run with an external origin. Links that arrive before the runtime
/// is connected wait; one question is open at a time.
@MainActor
@Observable
final class AgentLinkCoordinator {
    enum Decision: Equatable {
        case run(AgentDeepLink)
        /// The agent is not trusted: a link never starts it; the person is offered the trust review.
        case reviewTrust(AgentDeepLink)
        case ask(AgentDeepLink)
        case reject(AgentDeepLinkProblem)
    }

    /// The link the open question is about.
    private(set) var pending: AgentDeepLink?
    /// The runtime accepts calls; set by the window that owns the connection.
    var isReady = false {
        didSet { if isReady { drain() } }
    }
    /// A question needs a window: the app brings one up (links can arrive with none open).
    var onNeedsWindow: (() -> Void)?
    /// Text, isError and the run chat a successful start can open.
    var onNotice: ((String, Bool, String?) -> Void)?
    /// The agent whose trust card the person should read ("Review and trust").
    var onReviewTrust: ((AgentDeepLink) -> Void)?

    private let consent: AgentLinkConsent
    /// The runtime that holds the agents, asked per link: nil while it is down.
    private var runtime: (() -> AgentLinkAPI?)?
    private var held: [URL] = []
    private var isDraining = false

    init(consent: AgentLinkConsent = AgentLinkConsent()) {
        self.consent = consent
    }

    func configure(api: AgentLinkAPI) {
        runtime = { api }
    }

    func configure(runtime: @escaping () -> AgentLinkAPI?) {
        self.runtime = runtime
    }

    /// A link already allowed (and without text) runs at once; anything else is asked about or refused.
    static func decide(_ url: URL, consent: AgentLinkConsent) -> Decision {
        switch AgentDeepLinkParser.parse(url) {
        case .failure(let problem): return .reject(problem)
        case .success(let link): return decide(link, consent: consent)
        }
    }

    static func decide(_ link: AgentDeepLink, consent: AgentLinkConsent) -> Decision {
        if link.trust.needsTrust { return .reviewTrust(link) }
        return consent.isAllowed(link) ? .run(link) : .ask(link)
    }

    func receive(_ url: URL) {
        held.append(url)
        drain()
    }

    /// "Allow and start": remembered for this agent, so later links run without asking.
    func confirm() {
        guard let link = pending else { return }
        consent.allow(link)
        pending = nil
        if let api = runtime?() { start(link, on: api) } else { fail(String(localized: "Chat is not running, so automations cannot be reached.")) }
        drain()
    }

    func cancel() {
        pending = nil
        drain()
    }

    private func drain() {
        guard isReady, runtime != nil, !isDraining else { return }
        isDraining = true
        Task { await drainHeld() }
    }

    /// One link at a time: resolve it against the runtime, then run, ask or refuse it.
    private func drainHeld() async {
        defer { isDraining = false }
        while pending == nil, !held.isEmpty {
            guard let api = runtime?() else {
                held.removeAll()
                fail(String(localized: "Chat is not running, so automations cannot be reached."))
                return
            }
            switch AgentDeepLinkParser.parse(held.removeFirst()) {
            case .failure(let problem):
                fail(problem.message)
            case .success(var link):
                if let target = await api.resolveAgentLink(name: link.name, projectId: link.projectId) {
                    link.resolvedProjectId = target.projectId
                    link.digest = target.trustDigest
                    link.source = target.source
                    link.trust = target.trust
                }
                switch Self.decide(link, consent: consent) {
                case .reject(let problem): fail(problem.message)
                case .run(let link): start(link, on: api)
                case .reviewTrust(let link): needsReview(link)
                case .ask(let link):
                    pending = link
                    onNeedsWindow?()
                }
            }
        }
    }

    private func start(_ link: AgentDeepLink, on api: AgentLinkAPI) {
        let request = AgentRunRequest(name: link.name, projectId: link.runProjectId, extraText: link.text, external: true)
        Task { [weak self] in
            do {
                let sessionId = try await api.start(request)
                self?.onNotice?(String(localized: "Started @\(link.name)"), false, sessionId)
            } catch let refusal as AgentRunRefusal where refusal.needsTrust {
                self?.needsReview(link)
            } catch {
                self?.fail(String(localized: "Could not start @\(link.name) — \(error.localizedDescription)"))
            }
        }
    }

    /// A refusal or failure is for the person to read: like a question, it brings a window up when none is open.
    private func fail(_ text: String) {
        onNeedsWindow?()
        onNotice?(text, true, nil)
    }

    private func needsReview(_ link: AgentDeepLink) {
        onNeedsWindow?()
        onReviewTrust?(link)
    }
}
