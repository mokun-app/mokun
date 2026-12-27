import MokunGUIKit
import Foundation

/// Where a deferred message body stands. A row without an entry was never requested.
enum FullMessageTextState: Equatable {
    case loading
    case failed
    case loaded(String)
}

/// Whole bodies the runtime cut to a preview, fetched on demand and kept for as long as the chat is
/// open: the text of user / assistant messages (`textDeferred`) and the steps of a turn whose rail
/// shipped light (`bodiesDeferred` — a thought's reasoning arrives as its first 240 characters).
@MainActor
final class FullMessageTextStore: ObservableObject {
    /// Returns the whole text of one message, nil when it could not be fetched.
    typealias Fetch = @MainActor (_ messageId: String) async -> String?
    /// Returns the un-projected steps of one turn, nil when they could not be fetched.
    typealias FetchTurn = @MainActor (_ turnId: String) async -> [TurnStepSnapshot]?

    @Published private(set) var states: [String: FullMessageTextState] = [:]
    /// Settled steps of fetched turns by turn id, then step id. A settled step's body no longer
    /// changes, so a live turn keeps them while it grows and fetches again only for new steps.
    @Published private(set) var turnSteps: [String: [String: TurnStepSnapshot]] = [:]
    private var fetch: Fetch?
    private var fetchTurn: FetchTurn?
    private var inFlight: [String: Task<String?, Never>] = [:]
    private var turnsInFlight: Set<String> = []

    /// Connects the store to its chat; a load before this fails the row, and Retry works once bound.
    func bind(fetch: @escaping Fetch, fetchTurn: FetchTurn? = nil) {
        self.fetch = fetch
        self.fetchTurn = fetchTurn
    }

    /// `light` with every step the store holds whole in place of its preview.
    func steps(_ light: [TurnStepSnapshot], turnId: String?) -> [TurnStepSnapshot] {
        guard let turnId, let whole = turnSteps[turnId], !whole.isEmpty else { return light }
        return light.map { whole[$0.id] ?? $0 }
    }

    /// What an opening row of `turn`'s rail calls; nil when the wire shipped the turn whole.
    func bodiesRequest(for turn: LiveTurnPresentation?) -> (@MainActor () -> Void)? {
        guard let turn, turn.bodiesDeferred == true else { return nil }
        return { [weak self] in
            Task { await self?.loadTurnBodies(turnId: turn.turnId, light: turn.steps) }
        }
    }

    /// Fetches a light turn's steps when one of `light` is settled but not held whole yet; a row that
    /// opens asks for this, so a closed rail never costs a request.
    func loadTurnBodies(turnId: String?, light: [TurnStepSnapshot]) async {
        guard let turnId, let fetchTurn, !turnsInFlight.contains(turnId) else { return }
        let held = turnSteps[turnId] ?? [:]
        guard light.contains(where: { $0.isSettled && held[$0.id] == nil }) else { return }
        turnsInFlight.insert(turnId)
        defer { turnsInFlight.remove(turnId) }
        guard let fetched = await fetchTurn(turnId) else { return }
        var next = turnSteps[turnId] ?? [:]
        for step in fetched where step.isSettled { next[step.id] = step }
        turnSteps[turnId] = next
    }

    func fullText(of messageId: String) -> String? {
        if case .loaded(let text) = states[messageId] { return text }
        return nil
    }

    /// The text to draw: the whole body once fetched, else what the wire carried.
    func displayText(for message: ChatMessage) -> String {
        fullText(of: message.id) ?? message.text ?? ""
    }

    /// The row still shows only the wire preview.
    func isPreview(_ message: ChatMessage) -> Bool {
        message.textDeferred == true && fullText(of: message.id) == nil
    }

    /// Loads (once, concurrent callers share the request) and caches the whole body.
    @discardableResult
    func load(_ messageId: String) async -> String? {
        if let text = fullText(of: messageId) { return text }
        if let running = inFlight[messageId] { return await running.value }
        guard let fetch else {
            states[messageId] = .failed
            return nil
        }
        states[messageId] = .loading
        let task = Task { await fetch(messageId) }
        inFlight[messageId] = task
        let text = await task.value
        inFlight[messageId] = nil
        if let text, !text.isEmpty {
            states[messageId] = .loaded(text)
            return text
        }
        states[messageId] = .failed
        return nil
    }

    /// The text a copy / edit action must use: the message body, fetched first when deferred.
    func actionText(for message: ChatMessage) async -> String? {
        guard message.textDeferred == true else { return message.text ?? "" }
        return await load(message.id)
    }
}

extension TurnStepSnapshot {
    var isSettled: Bool { phase == .completed || phase == .failed || phase == .cancelled }
}

extension CompanionAPI {
    /// A whole-body read (`fetchTurnDetails`, `fetchMessageDetails`) of chat `sessionId`. The read names its
    /// chat in `params.id`, and the runtime answers a chat it released from the saved copy; the envelope keeps
    /// the chat on screen, so reading another chat (the offline prefetch) never moves the focus the stream follows.
    func readDetails(_ method: String, of sessionId: String, _ params: [String: Any]) async -> (data: Data, status: Int)? {
        await rawAction(method, params: params.merging(["id": sessionId]) { _, id in id })
    }

    /// The un-projected steps of one turn (`fetchTurnDetails`); nil when the Mac did not deliver them.
    func fetchTurnSteps(sessionId: String, turnId: String) async -> [TurnStepSnapshot]? {
        if let reply = await readDetails("fetchTurnDetails", of: sessionId, ["turnId": turnId]),
           reply.status == 200, let steps = Self.turnSteps(fromTurnDetailsReply: reply.data) {
            // Only a turn whose steps all settled is final; a running one would freeze half-done offline.
            if steps.allSatisfy(\.isSettled) { ChatCache.saveTurn(steps, sessionId: sessionId, turnId: turnId) }
            return steps
        }
        return ChatCache.loadTurn(sessionId: sessionId, turnId: turnId)
    }

    /// `fetchTurnDetails` reply: `{ result: { success, turn: { turnPresentation: { steps } } } }`.
    nonisolated static func turnSteps(fromTurnDetailsReply data: Data) -> [TurnStepSnapshot]? {
        struct Reply: Decodable {
            struct Result: Decodable {
                struct Turn: Decodable { let turnPresentation: LiveTurnPresentation }
                let success: Bool?
                let turn: Turn?
            }
            let result: Result?
        }
        guard let result = (try? JSONDecoder().decode(Reply.self, from: data))?.result,
              result.success != false, let steps = result.turn?.turnPresentation.steps, !steps.isEmpty
        else { return nil }
        return steps
    }

    /// `fetchMessageDetails` reply: `{ result: { success, message: { text? } } }`.
    nonisolated static func fullText(fromMessageDetailsReply data: Data) -> String? {
        struct Reply: Decodable {
            struct Result: Decodable {
                struct Message: Decodable { let text: String? }
                let success: Bool?
                let message: Message?
            }
            let result: Result?
        }
        guard let result = (try? JSONDecoder().decode(Reply.self, from: data))?.result,
              result.success != false, let text = result.message?.text, !text.isEmpty else { return nil }
        return text
    }
}
