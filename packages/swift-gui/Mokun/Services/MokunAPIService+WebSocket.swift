import MokunGUIKit
import Foundation
import Synchronization

/// A full `state` frame for the one-pass decode path (the `type` key is
/// already confirmed by the frame marker; `AgentState` decodes `data`).
private struct FullStateEnvelope: Decodable {
    let data: AgentState
    /// Revision of the baseline this frame sets; absent from a runtime without revisions.
    let rev: Int?
}

/// Lets exactly one of two racing callbacks resume a continuation.
private final class ResumeOnce: Sendable {
    private let done = Mutex(false)

    func claim() -> Bool {
        done.withLock { done in
            defer { done = true }
            return !done
        }
    }
}

extension MokunAPIService {
    /// First wait between reconnect attempts, doubling up to the max. The chat
    /// shows its "reconnecting" banner only once the first attempt had its chance.
    nonisolated static let reconnectBaseDelay: TimeInterval = 1
    nonisolated static let reconnectMaxDelay: TimeInterval = 30

    /// Largest single socket message the client accepts. Equal to the runtime's
    /// `IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET`, which bounds every `state` frame on
    /// the server; a frame over it fails `receive` and the socket never
    /// reconnects. The transport is loopback, so the cap bounds one frame, not
    /// throughput; Foundation's own default is 1 MiB.
    static let ipcMaximumMessageBytes = 64 * 1_048_576

    /// A silent socket (runtime wedged, network gone without a reset) is found by
    /// a ping the runtime must answer within `pongTimeout`.
    static let pingInterval: Duration = .seconds(15)
    static let pongTimeout: Duration = .seconds(10)

    func connectWebSocket() {
        stopSocketTasks()
        webSocketTask?.cancel(with: .goingAway, reason: nil)
        webSocketTask = nil
        webSocketGeneration &+= 1
        let generation = webSocketGeneration
        stateRevision.reset()

        guard !webSocketURL.isEmpty else { return }
        guard let url = URLComponents(string: webSocketURL)?.url else { return }

        // Token in the upgrade header rather than the query string — see the
        // matching note in ipc-server.ts. Loopback only here, but there is no
        // reason to keep the secret in a URL.
        var request = URLRequest(url: url)
        request.setValue(authToken, forHTTPHeaderField: "X-Mokun-Token")
        HostTimeZoneHeader.apply(to: &request)
        let socket = session.webSocketTask(with: request)
        socket.maximumMessageSize = Self.ipcMaximumMessageBytes
        webSocketTask = socket
        socket.resume()

        receiveTask = Task { [weak self] in await self?.receiveLoop(socket, generation: generation) }
        livenessTask = Task { [weak self] in await self?.livenessLoop(socket, generation: generation) }
    }

    /// Close the socket and stop reconnecting (the runtime is going away or
    /// the app is quitting). `configure(port:token:)` connects again.
    func disconnect() {
        stopSocketTasks()
        webSocketGeneration &+= 1
        webSocketTask?.cancel(with: .goingAway, reason: nil)
        webSocketTask = nil
        isConnected = false
        reconnectAttempts = 0
        settleOptimisticSwitch()
    }

    private func stopSocketTasks() {
        reconnectTask?.cancel()
        reconnectTask = nil
        receiveTask?.cancel()
        receiveTask = nil
        livenessTask?.cancel()
        livenessTask = nil
    }

    /// Runs off the main actor: each frame is decoded here and only the
    /// mutations hop to the main actor.
    private nonisolated func receiveLoop(_ socket: URLSessionWebSocketTask, generation: UInt64) async {
        while !Task.isCancelled {
            let message: URLSessionWebSocketTask.Message
            do {
                message = try await socket.receive()
            } catch {
                await socketLost(generation: generation)
                return
            }
            guard await acceptFrame(generation: generation) else { return }
            switch message {
            case .string(let text):
                handleWebSocketMessage(text)
            case .data(let data):
                if let text = String(data: data, encoding: .utf8) { handleWebSocketMessage(text) }
            @unknown default:
                break
            }
        }
    }

    private func acceptFrame(generation: UInt64) -> Bool {
        guard webSocketGeneration == generation else { return false }
        reconnectAttempts = 0
        return true
    }

    private func livenessLoop(_ socket: URLSessionWebSocketTask, generation: UInt64) async {
        while !Task.isCancelled {
            try? await Task.sleep(for: Self.pingInterval)
            guard !Task.isCancelled, webSocketGeneration == generation else { return }
            let alive = await Self.awaitPong(from: socket, timeout: Self.pongTimeout)
            guard !Task.isCancelled, webSocketGeneration == generation else { return }
            if alive {
                isConnected = true
            } else {
                NSLog("[MokunAPIService] runtime did not answer a ping; reconnecting")
                socketLost(generation: generation)
                return
            }
        }
    }

    /// True when the peer answered a ping within `timeout`. The continuation is
    /// resumed once, by whichever of the pong or the timer comes first.
    private nonisolated static func awaitPong(from socket: URLSessionWebSocketTask, timeout: Duration) async -> Bool {
        await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
            let once = ResumeOnce()
            let finish: @Sendable (Bool) -> Void = { alive in
                if once.claim() { continuation.resume(returning: alive) }
            }
            socket.sendPing { error in finish(error == nil) }
            Task {
                try? await Task.sleep(for: timeout)
                finish(false)
            }
        }
    }

    /// The socket failed or went silent: drop it and reconnect with backoff.
    /// A late second report for the same socket is a no-op.
    private func socketLost(generation: UInt64) {
        guard webSocketGeneration == generation else { return }
        webSocketGeneration &+= 1
        webSocketTask?.cancel(with: .goingAway, reason: nil)
        webSocketTask = nil
        isConnected = false
        scheduleReconnect()
    }

    /// Exponential backoff with jitter: 1s, 2s, 4s, … capped at 30s. A fixed
    /// short delay spam-retries for the whole time the runtime is down; the
    /// counter resets on the first successfully received message.
    private func scheduleReconnect() {
        reconnectAttempts += 1
        let delay = Self.reconnectDelay(attempt: reconnectAttempts)
        reconnectTask?.cancel()
        reconnectTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard !Task.isCancelled else { return }
            self?.connectWebSocket()
        }
    }

    nonisolated static func reconnectDelay(attempt: Int, jitter: Double = Double.random(in: 0...0.25)) -> TimeInterval {
        let exponent = min(max(attempt - 1, 0), 5)
        let base = min(reconnectMaxDelay, reconnectBaseDelay * pow(2.0, Double(exponent)))
        return base + base * jitter
    }

    /// Deliberately `nonisolated`: this decodes the **whole transcript** on every
    /// full `state` push. Letting it inherit the type's main-actor isolation would
    /// move that work onto the main thread — the exact cost the lightweight-patch
    /// mechanism exists to avoid. Parse here, hop per mutation below.
    ///
    /// Full `state` frames take a one-pass fast path: the generic route parses the
    /// envelope to `[String: Any]` and re-serializes the dictionary back to `Data`
    /// before decoding — double work on a ≤640 KB frame. The exact marker cannot
    /// match `statePatch` (quote after `state`) or string content (quotes inside
    /// JSON strings are escaped).
    nonisolated func handleWebSocketMessage(_ text: String) {
        if text.contains("\"type\":\"state\"") {
            let decodeBegan = SessionTiming.begin()
            if let payload = text.data(using: .utf8),
               let envelope = try? JSONDecoder().decode(FullStateEnvelope.self, from: payload) {
                defer { SessionTiming.end("state.decode", decodeBegan) }
                applyFullState(envelope.data, rev: envelope.rev)
                return
            }
            // Fall through to the generic route: it owns the failure surface
            // for frames this fast path could not decode.
            SessionTiming.end("state.decode", decodeBegan)
        }

        guard let data = text.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = json["type"] as? String else { return }

        if type == "runtimeError" {
            let category = json["category"] as? String ?? "unknown"
            let message = json["message"] as? String ?? String(localized: "Unknown error")
            Task { @MainActor in
                self.lastRuntimeError = RuntimeError(category: category, message: message)
            }
            return
        }

        if type == "sessionListUpdated" {
            Task { @MainActor in
                self.sessionListUpdateCount += 1
            }
            return
        }

        if type == "statePatch", let dataDict = json["data"] as? [String: Any] {
            let prepared = AgentStatePatchPlane.predecoded(dataDict)
            let stamp = StatePatchStamp(envelope: json)
            Task { @MainActor in
                self.isConnected = true
                self.receiveStatePatch(prepared, stamp: stamp)
            }
            return
        }

        if type == "state", let dataDict = json["data"] as? [String: Any] {
            let decodeBegan = SessionTiming.begin()
            defer { SessionTiming.end("state.decode", decodeBegan) }
            guard let stateData = try? JSONSerialization.data(withJSONObject: dataDict) else {
                Task { @MainActor in
                    self.lastStateDecodeError = String(localized: "Could not serialize automation state payload")
                }
                return
            }

            do {
                let newState = try JSONDecoder().decode(AgentState.self, from: stateData)
                applyFullState(newState, rev: json["rev"] as? Int)
            } catch {
                failFullStateDecode(error)
            }
        }
    }

    /// Apply a decoded full-state frame on the main actor (merges keep the
    /// locally expanded transcript where the wire frame is not newer).
    nonisolated func applyFullState(_ newState: sending AgentState, rev: Int? = nil) {
        Task { @MainActor in
            let applyBegan = SessionTiming.begin()
            defer { SessionTiming.end("state.apply", applyBegan) }
            self.isConnected = true
            self.lastStateDecodeError = nil

            let gate = self.gateFullState(sessionId: newState.sessionId)
            if gate == .drop { return }

            self.stateRevision.adoptFull(rev: rev)
            self.rememberIncognito(newState)
            if gate == .settle {
                self.applySettlingFrame(newState)
                return
            }
            let previous = self.currentState
            if let previous,
               AgentStateMerge.shouldKeepLocalTranscript(previous: previous, incoming: newState) {
                // Copy-with: adopt every live field, keep the local transcript.
                var merged = newState
                merged.messages = previous.messages
                merged.transcriptOlderAvailable = AgentStateMerge.transcriptOlderAvailable(
                    previous: previous,
                    incoming: newState,
                    mergedMessageCount: merged.messages.count
                )
                self.currentState = merged
                self.refreshHistoryAfterFullFrame(replacing: previous)
            } else if let previous, previous.sessionId == newState.sessionId {
                var merged = newState
                merged.messages = AgentStateMerge.messagesApplyingFrame(
                    local: previous.messages,
                    incoming: newState.messages,
                    olderAvailable: newState.transcriptOlderAvailable
                )
                merged.transcriptOlderAvailable = AgentStateMerge.transcriptOlderAvailable(
                    previous: previous,
                    incoming: newState,
                    mergedMessageCount: merged.messages.count
                )
                self.currentState = merged
                self.refreshHistoryAfterFullFrame(replacing: previous)
                if !merged.sessionId.isEmpty && !merged.messages.isEmpty {
                    self.cacheSessionMessages(
                        sessionId: merged.sessionId, messages: merged.messages)
                }
            } else {
                self.currentState = newState
                self.refreshHistoryAfterFullFrame(replacing: previous)
                if !newState.sessionId.isEmpty && !newState.messages.isEmpty {
                    self.cacheSessionMessages(
                        sessionId: newState.sessionId, messages: newState.messages)
                }
            }
        }
    }

    /// The frame that settled an optimistic switch: its rows are authoritative
    /// from the first one on (rows a dropped patch deleted must not return),
    /// while older pages the user had expanded stay, and the cache keeps the
    /// whole transcript rather than the viewport.
    func applySettlingFrame(_ frame: AgentState) {
        let painted = currentState?.sessionId == frame.sessionId ? currentState?.messages : nil
        var settled = frame
        settled.messages = AgentStateMerge.messagesApplyingFrame(
            local: painted ?? sessionMessageCache[frame.sessionId] ?? [],
            incoming: frame.messages,
            olderAvailable: frame.transcriptOlderAvailable
        )
        let previous = currentState
        currentState = settled
        refreshHistoryAfterFullFrame(replacing: previous)
        if !settled.sessionId.isEmpty && !settled.messages.isEmpty {
            cacheSessionMessages(sessionId: settled.sessionId, messages: settled.messages)
        }
    }

    /// Schema drift / transient glitch surface for a full-state decode failure:
    /// surface the banner and retry once over HTTP (flag-guarded so a stream of
    /// failing pushes doesn't stampede the endpoint).
    nonisolated func failFullStateDecode(_ error: Error) {
        Task { @MainActor [weak self] in
            NSLog("[MokunAPIService] Automation state decode failed: \(error)")
            self?.resyncAfterDecodeFailure(
                String(localized: "Automation state decode failed: \(error.localizedDescription)")
            )
        }
    }

    /// Surface a state the app could not read and fetch the runtime's whole
    /// state once (a resync may settle a pending session switch).
    func resyncAfterDecodeFailure(_ message: String) {
        lastStateDecodeError = message
        guard !stateDecodeRetryInFlight else { return }
        stateDecodeRetryInFlight = true
        Task { [weak self] in
            _ = try? await self?.getState(resolvingSwitch: true)
            await MainActor.run { self?.stateDecodeRetryInFlight = false }
        }
    }

    /// Ask the runtime for its baseline as a full `state` frame (a patch did not
    /// line up). Without a socket the HTTP snapshot does the same.
    func requestStateResync() {
        Task { [weak self] in
            guard let self else { return }
            do {
                guard let socket = self.webSocketTask else { throw APIError.invalidURL }
                try await socket.send(.string(StateStreamRevision.resyncRequest))
            } catch {
                _ = try? await self.getState()
            }
        }
    }

    func applyStatePatch(_ patch: [String: Any]) {
        guard currentState != nil else { return }
        applyPatchInPlace(patch)
        if PatchDecodeFailures.take() > 0 {
            resyncAfterDecodeFailure(String(localized: "A state update could not be read; reloading the chat state."))
        }
        // Transcript identity only moves on message keys — live tok/s patches must
        // not rebuild the tool index or bump historyEpoch.
        if patch.keys.contains("messagesDelta")
            || patch.keys.contains("messages")
            || patch.keys.contains("transcriptOlderAvailable") {
            refreshHistoryIsolationFromCurrentState(
                force: patch.keys.contains("messagesDelta") || patch.keys.contains("messages")
            )
        }
    }
}
