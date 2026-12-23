import MokunGUIKit
import Foundation
import os

// The runtime's state stream on the phone: the full `state` snapshot (socket frame or `/api/state`),
// the `statePatch` diffs gated by `StateStreamRevision`, and the offline transcript cache it feeds.
extension CompanionAPI {
    func refreshState() async {
        guard let baseURL else { return }
        var req = URLRequest(url: baseURL.appendingPathComponent("api/state"))
        req.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        let epoch = hostEpoch
        guard let (data, response) = try? await session.data(for: req), epoch == hostEpoch else { return }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard let snapshot = Self.answer(CompanionState.self, from: data, status: status) else { return }
        let rev = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: StateStreamRevision.header)
            .flatMap(Int.init)
        // The socket may have applied newer patches while this request was in flight.
        guard !stateRevision.predates(fullRev: rev) else { return }
        stateRevision.adoptFull(rev: rev)
        state = snapshot
    }

    /// Offline-cache write: debounced, encoded and written off the main actor.
    /// The snapshot is taken now, so a chat switch inside the debounce window
    /// still saves the chat it was taken from.
    private func scheduleChatCacheSave() {
        if let other = cachePending.take(unlessFor: state.sessionId) {
            ChatCache.saveInBackground(other)
        }
        // An incognito chat leaves nothing behind, on the phone either.
        guard let sid = state.sessionId, let msgs = state.messages, state.generating != true,
              state.incognito != true else { return }
        cachePending.stage(ChatCacheSnapshot(messages: msgs, sessionId: sid, todos: state.todos))
        cacheSaveTask?.cancel()
        cacheSaveTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(1.5))
            guard !Task.isCancelled, let self, let snapshot = self.cachePending.take() else { return }
            ChatCache.saveInBackground(snapshot)
        }
    }

    /// Writes any pending transcript now (app leaving the foreground). Goes
    /// through the cache's serial queue, so it lands after earlier background
    /// writes and an older snapshot can never overwrite it.
    func flushChatCache() {
        cacheSaveTask?.cancel()
        cacheSaveTask = nil
        guard let snapshot = cachePending.take() else { return }
        ChatCache.saveAndWait(snapshot)
    }

    /// Frame parsing runs on the socket's delivery queue: a full `state`
    /// snapshot carries the whole transcript.
    private nonisolated static let log = Logger(subsystem: "dev.mokun.companion", category: "socket")

    private nonisolated static func decodeFrame(
        _ result: Result<URLSessionWebSocketTask.Message, Error>
    ) -> WsFrame {
        switch result {
        case .success(let message):
            guard case .string(let text) = message, let data = text.data(using: .utf8) else { return .ignored }
            do {
                return .envelope(try JSONDecoder().decode(WsEnvelope.self, from: data))
            } catch {
                log.error("Undecodable socket frame (\(data.count) bytes): \(String(describing: error), privacy: .public)")
                return .ignored
            }
        case .failure:
            return .failure
        }
    }

    func receiveLoop(_ task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            let frame = CompanionAPI.decodeFrame(result)
            Task { @MainActor [weak self] in
                guard let self, self.wsTask === task else { return }
                switch frame {
                case .envelope(let envelope):
                    // The socket answered: only now does a drop count as a fresh failure, not a loop.
                    self.reconnectAttempts = 0
                    switch envelope.type {
                    case "state":
                        if let full = envelope.data {
                            self.stateRevision.adoptFull(rev: envelope.rev)
                            self.state = full
                        }
                    case "statePatch":
                        if let patch = envelope.data { self.receiveStatePatch(patch, stamp: envelope.stamp, on: task) }
                    case "sessionListUpdated":
                        // The socket reads (and answers the Mac's pings) only while this loop is armed, so
                        // the list's HTTP round trips run beside it, never ahead of the next frame.
                        self.refreshSessionsBesideSocket()
                    default:
                        break
                    }
                    if envelope.type == "state" || envelope.type == "statePatch" {
                        self.notifier.observe(self)
                    }
                    // Cache the active chat's messages for offline viewing.
                    self.scheduleChatCacheSave()
                    self.receiveLoop(task)
                case .ignored:
                    self.receiveLoop(task)
                case .failure:
                    // Backgrounding / network drop kills the socket; reconnect
                    // gets a fresh full snapshot from the runtime, nothing lost.
                    self.wsTask = nil
                    if self.shouldStayConnected {
                        self.scheduleReconnect(reason: "Socket closed.")
                    }
                }
            }
        }
    }

    /// A patch is a diff against the frame before it: applied only when it lines up with the baseline held,
    /// otherwise dropped and the baseline asked for on the socket (the HTTP snapshot when that fails).
    private func receiveStatePatch(_ patch: CompanionState, stamp: StatePatchStamp, on task: URLSessionWebSocketTask) {
        switch stateRevision.judge(stamp, currentSessionId: state.sessionId) {
        case .apply: state.apply(patch: patch)
        case .drop: break
        case .dropAndResync:
            Task { [weak self] in
                do { try await task.send(.string(StateStreamRevision.resyncRequest)) } catch {
                    await self?.refreshState()
                }
            }
        }
    }
}

/// One parsed socket delivery; decoded off the main actor, applied on it. The
/// envelope is a plain value that nothing touches after the hand-off.
private enum WsFrame: @unchecked Sendable {
    case envelope(WsEnvelope)
    case ignored
    case failure
}

struct WsEnvelope: Codable {
    let type: String
    let data: CompanionState?
    /// Patch-baseline revision of the frame, the one a patch was diffed against, and its chat.
    var rev: Int? = nil
    var baseRev: Int? = nil
    var sessionId: String? = nil

    var stamp: StatePatchStamp { StatePatchStamp(rev: rev, baseRev: baseRev, sessionId: sessionId) }
}
