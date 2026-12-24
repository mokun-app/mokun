import Foundation
import ImageIO
import Network
import UIKit

/// What the phone fetches before it is asked, so the latest chats read without the Mac.
enum OfflinePrefetchPolicy {
    /// Most recent listed chats kept readable offline without having been opened.
    /// @provenance design
    static let recentChats = 30

    /// Of those, the newest whose step bodies and long texts are fetched too: the ones most likely read
    /// in depth, while the first sync of all `recentChats` stays a few dozen requests.
    /// @provenance design
    static let detailedChats = 8

    /// Step bodies and long message texts fetched per chat, newest first: the ones a person opens
    /// from the activity sheet or the "show more" of the last answers.
    /// @provenance design
    static let detailsPerChat = 6

    /// Largest picture kept for offline reading; a bigger file costs more budget than it is worth.
    /// @provenance design
    static let maxCachedImageBytes = 4 * 1_048_576

    /// Prefetch only while it costs the person nothing: in front or in a refresh window iOS granted,
    /// connected, and on a network that is neither metered nor in Low Data Mode.
    static func allows(isConstrained: Bool, isExpensive: Bool, inWindow: Bool, isConnected: Bool) -> Bool {
        inWindow && isConnected && !isConstrained && !isExpensive
    }

    /// The chats to fetch: the newest ones the phone holds no fresh copy of. `transcriptAge` is when
    /// the phone's copy was written; a copy at least as new as the chat's last change is skipped.
    static func targets(sessions: [SessionSummary], transcriptAge: (String) -> Date?) -> [SessionSummary] {
        let candidates = sessions
            .filter { !$0.isDesignProject && !$0.isArchived }
            .sorted { ($0.updatedAt ?? 0) > ($1.updatedAt ?? 0) }
            .prefix(recentChats)
        return candidates.filter { session in
            guard let age = transcriptAge(session.id) else { return true }
            return age.timeIntervalSince1970 * 1000 < (session.updatedAt ?? 0)
        }
    }

    /// A chat that has messages on the Mac but none on this phone, read while the Mac is away: it says so
    /// instead of greeting like a new chat.
    static func lacksCopy(messageCount: Int?, isConnected: Bool) -> Bool {
        !isConnected && (messageCount ?? 0) > 0
    }

    struct Details: Equatable {
        var turnIds: [String] = []
        var textMessageIds: [String] = []
    }

    /// Which turns ship light (their step bodies are fetched on open) and which texts are cut to a
    /// preview, newest first, bounded.
    static func details(in messages: [ChatMessage]) -> Details {
        var result = Details()
        for message in messages.reversed() {
            if result.turnIds.count < detailsPerChat, let turn = message.turnPresentation,
               turn.bodiesDeferred == true {
                result.turnIds.append(turn.turnId)
            }
            if result.textMessageIds.count < detailsPerChat, message.textDeferred == true {
                result.textMessageIds.append(message.id)
            }
        }
        return result
    }
}

extension CompanionAPI {
    /// The Mac did not answer the last attempt, or refused for good: what the phone holds is all there is.
    var isUnreachable: Bool {
        switch status {
        case .failed: true
        case .connecting: isRetrying
        default: false
        }
    }

    /// Called once the socket is up: queued messages first (the person is waiting on them), then the
    /// quiet prefetch.
    func afterConnect() {
        noteSynced()
        prefetchTask?.cancel()
        // The flush runs beside the prefetch: cancelling that one must not cut off a send under way.
        let flush = Task { [weak self] in
            await self?.flushOutbox()
            self?.retryOutboxWhileConnected()
        }
        prefetchTask = Task { [weak self] in
            await flush.value
            await self?.prefetchRecent()
        }
    }

    /// While the connection stands, a waiting message is tried again after a growing pause: a send that
    /// got no answer must not wait for the next reconnect.
    func retryOutboxWhileConnected() {
        guard outboxRetry == nil else { return }
        outboxRetry = Task { [weak self] in
            var attempt = 0
            while !Task.isCancelled {
                attempt += 1
                try? await Task.sleep(for: .seconds(ReconnectBackoff.delay(attempt: attempt)))
                guard let self, !Task.isCancelled, self.status == .connected,
                      Outbox.shared.hasSendable(surface: self.surface) else { break }
                await self.flushOutbox()
            }
            // A cancelled loop was already replaced by `disconnect`.
            if !Task.isCancelled { self?.outboxRetry = nil }
        }
    }

    /// Points the offline cache and the outbox at `host` and shows what the phone holds of it.
    func activateOfflineCache(for host: CompanionHost) {
        if ChatCache.activeHost != host.id { ChatCache.activate(host.id) }
        Outbox.shared.activate(host: host.id)
        if lastSyncedAt == nil { lastSyncedAt = ChatCache.lastSync() }
        if !surface.isCode, sessions.isEmpty {
            sessions = ChatCache.loadSessions().filter { !$0.isDesignProject }
        }
    }

    func noteSynced() {
        let now = Date()
        lastSyncedAt = now
        ChatCache.markSynced(now)
    }

    /// After a complete list: the stored files of the chats it dropped go, and their waiting messages
    /// stop waiting; a chat that `returned` shows its messages again, unsent. A chat the list never held is
    /// left alone.
    func forgetDropped(_ dropped: Set<String>, returned: Set<String>) {
        ChatCache.remove(chats: dropped)
        Outbox.shared.follow(returned: returned, dropped: dropped)
    }

    /// A drive mounted again is announced by nothing: while any listed chat is marked unavailable, the
    /// moments a person looks (the drawer, the app's return, another chat) read the list again.
    func recheckUnavailableChats() {
        guard status == .connected, sessions.contains(where: \.isUnavailable) else { return }
        refreshSessionsBesideSocket()
    }

    func flushOutbox() async {
        await Outbox.shared.flush(surface: surface) { [weak self] item in
            guard let self else { return .rejected(code: SendResult.unreachableCode, reason: "", missing: []) }
            return await self.sendMessage(item.text, clientMessageId: item.id, sessionId: item.sessionId)
        }
    }

    private var mayPrefetch: Bool {
        OfflinePrefetchPolicy.allows(
            isConstrained: currentPath?.isConstrained ?? false, isExpensive: currentPath?.isExpensive ?? false,
            inWindow: UIApplication.shared.applicationState == .active || inRefreshWindow,
            isConnected: status == .connected)
    }

    /// The chat surface fetches for every listed chat. Code chats are listed only while the computer
    /// allows them from the phone; it serves their transcripts without waking their repo.
    func prefetchRecent() async {
        guard !surface.isCode else { return }
        let targets = OfflinePrefetchPolicy.targets(sessions: sessions, transcriptAge: ChatCache.transcriptAge)
        for (rank, session) in targets.enumerated() {
            guard mayPrefetch, !Task.isCancelled else { return }
            // The open chat is written from the live stream.
            guard session.id != onScreenSessionId else { continue }
            let messages = await peekSession(session.id)
            // A list that arrived meanwhile may have dropped the chat: it is not stored again.
            guard !messages.isEmpty, sessions.contains(where: { $0.id == session.id }) else { continue }
            let todos = ChatCache.loadTranscript(for: session.id)?.todos
            ChatCache.saveInBackground(ChatCacheSnapshot(messages: messages, sessionId: session.id, todos: todos))
            guard rank < OfflinePrefetchPolicy.detailedChats else { continue }
            let details = OfflinePrefetchPolicy.details(in: messages)
            for turnId in details.turnIds where mayPrefetch && !Task.isCancelled {
                _ = await fetchTurnSteps(sessionId: session.id, turnId: turnId)
            }
            for messageId in details.textMessageIds where mayPrefetch && !Task.isCancelled {
                _ = await fetchFullMessageText(sessionId: session.id, messageId: messageId)
            }
        }
    }

    /// Keeps a fetched picture for offline reading when it is a picture and small enough.
    static func cacheImage(_ data: Data, key: String) {
        guard data.count <= OfflinePrefetchPolicy.maxCachedImageBytes,
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              CGImageSourceGetType(source) != nil else { return }
        ChatCache.saveImage(data, key: key)
    }
}
