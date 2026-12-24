import Foundation

/// A text message typed while the Mac was out of reach, waiting to be sent. `id` is the
/// `clientMessageId` it is sent with, so a send that arrived but was never acknowledged is
/// admitted once by the runtime, never twice.
struct OutboxItem: Codable, Identifiable, Equatable {
    let id: String
    let sessionId: String
    /// `chat`, or the id of the code project whose runtime owns the chat.
    let surface: String
    var text: String
    let createdAt: Date
    /// Set while its chat is not on the computer's list: it is not sent, only shown until the person
    /// deletes it or the chat is listed again. Optional so a stored queue without it still reads.
    var chatGone: Bool? = nil
    /// Set when its chat came back: the message was shown as unavailable, so only the person sends it.
    var held: Bool? = nil

    var isStranded: Bool { chatGone == true }
    var isHeld: Bool { held == true }
}

/// The ordered queue of waiting messages. Pure value: ordering, cancel and edit are tested without I/O.
struct OutboxQueue: Codable, Equatable {
    private(set) var items: [OutboxItem] = []

    /// Per-chat cap: a phone left offline for a day must not pile up an unbounded backlog.
    /// @provenance design
    static let maxPerChat = 20

    @discardableResult
    mutating func enqueue(_ item: OutboxItem) -> Bool {
        guard !item.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              self.items(inSession: item.sessionId).count < Self.maxPerChat,
              !items.contains(where: { $0.id == item.id }) else { return false }
        items.append(item)
        return true
    }

    mutating func cancel(id: String) { items.removeAll { $0.id == id } }

    mutating func edit(id: String, text: String) {
        guard let index = items.firstIndex(where: { $0.id == id }) else { return }
        items[index].text = text
    }

    func items(inSession sessionId: String) -> [OutboxItem] { items.filter { $0.sessionId == sessionId } }

    /// What one runtime surface has to send, oldest first.
    func pending(surface: String) -> [OutboxItem] {
        items.filter { $0.surface == surface && !$0.isStranded && !$0.isHeld }
    }

    /// Lets a held message go out like any other.
    mutating func release(id: String) {
        guard let index = items.firstIndex(where: { $0.id == id }) else { return }
        items[index].held = nil
    }

    /// The messages whose chat is gone, oldest first.
    var stranded: [OutboxItem] { items.filter(\.isStranded) }

    /// Marks the messages of the chats `sessionIds` as gone or back (a message that comes back is held);
    /// returns whether any changed.
    @discardableResult
    mutating func mark(chatGone: Bool, sessions sessionIds: Set<String>) -> Bool {
        var changed = false
        for index in items.indices
        where sessionIds.contains(items[index].sessionId) && items[index].isStranded != chatGone {
            items[index].chatGone = chatGone
            items[index].held = !chatGone
            changed = true
        }
        return changed
    }

    static func surfaceKey(_ surface: RuntimeSurface) -> String { surface.codeProjectId ?? "chat" }

    /// `pending` without every refused message and what waits behind it in the same chat.
    static func sendable(_ pending: [OutboxItem], refused: Set<String>) -> [OutboxItem] {
        var held: Set<String> = []
        return pending.filter { item in
            if refused.contains(item.id) { held.insert(item.sessionId) }
            return !held.contains(item.sessionId)
        }
    }
}

/// The outbox the app shows and flushes; persisted per Mac so a queued message survives a relaunch.
@MainActor
final class Outbox: ObservableObject {
    static let shared = Outbox()

    @Published private(set) var queue = OutboxQueue()
    /// Chats a flush is sending from, so two triggers (socket up, foreground) never send twice.
    private var flushing: Set<String> = []

    private var loadedHost: UUID?

    /// Loads `host`'s queue unless it is the one already held.
    func activate(host: UUID) {
        guard loadedHost != host else { return }
        loadedHost = host
        refusals = [:]
        queue = ChatCache.loadOutbox()
    }

    /// The Mac was removed: its queued messages went with its cache.
    func forget(host: UUID) {
        guard loadedHost == host else { return }
        loadedHost = nil
        queue = OutboxQueue()
        refusals = [:]
    }

    @discardableResult
    func enqueue(text: String, sessionId: String, surface: RuntimeSurface, id: String = UUID().uuidString) -> Bool {
        let item = OutboxItem(
            id: id, sessionId: sessionId, surface: OutboxQueue.surfaceKey(surface), text: text, createdAt: Date())
        guard queue.enqueue(item) else { return false }
        persist()
        return true
    }

    func cancel(id: String) {
        refusals[id] = nil
        queue.cancel(id: id)
        persist()
    }

    func edit(id: String, text: String) {
        refusals[id] = nil
        queue.edit(id: id, text: text)
        persist()
    }

    /// The messages waiting in this chat; a stranded one is in `stranded` instead.
    func items(inSession sessionId: String) -> [OutboxItem] {
        queue.items(inSession: sessionId).filter { !$0.isStranded }
    }

    /// The messages of every chat that is gone: no chat is left to show them in.
    var stranded: [OutboxItem] { queue.stranded }

    /// What a complete chat list says: a chat it dropped strands its messages, one that returned to it
    /// gets them back, held.
    func follow(returned: Set<String>, dropped: Set<String>) {
        let gone = mark(chatGone: true, sessions: dropped)
        let back = mark(chatGone: false, sessions: returned)
        if gone || back { persist() }
    }

    /// The person sends a held message.
    func release(id: String) {
        refusals[id] = nil
        queue.release(id: id)
        persist()
    }

    /// Publishes only a change: a list arrives far more often than a chat leaves it. A stranded message
    /// drops the refusal it had.
    private func mark(chatGone: Bool, sessions sessionIds: Set<String>) -> Bool {
        var next = queue
        guard next.mark(chatGone: chatGone, sessions: sessionIds) else { return false }
        queue = next
        for item in next.stranded where refusals[item.id] != nil { refusals[item.id] = nil }
        return true
    }

    /// Why the Mac refused a waiting message, by item id; the row says so until it is edited or cancelled.
    @Published private(set) var refusals: [String: String] = [:]

    /// Whether this surface holds a message that could go out now, not one behind a refused message of its chat.
    func hasSendable(surface: RuntimeSurface) -> Bool {
        let unavailable = unavailableChats()
        return OutboxQueue.sendable(
            queue.pending(surface: OutboxQueue.surfaceKey(surface)), refused: Set(refusals.keys))
            .contains { !unavailable.contains($0.sessionId) }
    }

    /// The chats whose folder the computer cannot reach, as the last stored list says: their messages wait
    /// until a list names them without the mark.
    private func unavailableChats() -> Set<String> {
        Set(ChatCache.loadSessions().filter(\.isUnavailable).map(\.id))
    }

    /// Sends this surface's waiting messages, each chat's in order. A message the Mac refuses stays queued
    /// with its reason and holds back only its own chat; the other chats' messages still go out. A chat the
    /// Mac does not have strands its messages. When the Mac cannot be reached, everything waits.
    func flush(surface: RuntimeSurface, send: (OutboxItem) async -> SendResult) async {
        let key = OutboxQueue.surfaceKey(surface)
        let host = loadedHost
        let run = "\(host?.uuidString ?? "")|\(key)"
        guard flushing.insert(run).inserted else { return }
        defer { flushing.remove(run) }
        var waiting = unavailableChats()
        while let next = queue.pending(surface: key).first(where: { !waiting.contains($0.sessionId) }) {
            let result = await send(next)
            // Another Mac's queue was loaded while this message was under way.
            guard loadedHost == host else { return }
            switch result {
            case .sent:
                refusals[next.id] = nil
                queue.cancel(id: next.id)
                persist()
            case .rejected(let code, let reason, _):
                if result.isUnreachable { return }
                if code == SendResult.chatGoneCode {
                    if mark(chatGone: true, sessions: [next.sessionId]) { persist() }
                } else {
                    refusals[next.id] = reason
                    waiting.insert(next.sessionId)
                }
            }
        }
    }

    private func persist() { ChatCache.saveOutbox(queue) }
}

extension ChatCache {
    static func saveOutbox(_ queue: OutboxQueue) {
        guard let store = store() else { return }
        // Written in place, not queued: the queue is small and a relaunch right after must see it.
        put(queue, at: Paths.outbox, in: store)
    }

    static func loadOutbox() -> OutboxQueue {
        get(OutboxQueue.self, at: Paths.outbox) ?? OutboxQueue()
    }
}

extension SendResult {
    static let unreachableCode = "unreachable"
    static let chatGoneCode = "chat_gone"

    /// The result of a `sendMessage` reply. A send opens a saved chat by itself, so "not open" here means
    /// the computer has none under this id.
    static func ofSend(data: Data?, status: Int?) -> SendResult {
        let result = decode(from: data, status: status)
        guard let data, let status, case .rejected(_, let reason, let missing) = result,
              CompanionAPI.isSessionNotOpenReply(data, status: status) else { return result }
        return .rejected(code: chatGoneCode, reason: reason, missing: missing)
    }

    /// Whether this send's text may wait in the outbox: plain text the Mac did not take, written for the
    /// computer this client still talks to. The outbox of another computer has no chat to show it in.
    func queues(attachmentIds: [String], editId: String?, leftHost: Bool) -> Bool {
        isUnreachable && attachmentIds.isEmpty && editId == nil && !leftHost
    }

    /// Nothing says the Mac took the message, so it can wait and go later under the same id.
    var isUnreachable: Bool {
        if case .rejected(let code, _, _) = self { return code == Self.unreachableCode }
        return false
    }
}
