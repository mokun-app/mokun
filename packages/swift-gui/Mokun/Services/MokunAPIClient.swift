import Foundation

/// `@MainActor` to match its only conformer, `MokunAPIService`. A protocol that
/// is nonisolated while the conforming type is main-actor isolated lets a call
/// cross the boundary through the protocol witness — a data race Swift 6 rejects.
@MainActor
protocol MokunAPIClient: AnyObject {
    var currentState: AgentState? { get }
    var isConnected: Bool { get }

    func sendMessage(
        _ text: String,
        attachments: [String]?,
        commandHint: ComposerCommandHint?,
        chatMcpServers: [String]?,
        goal: Bool,
        sessionId: String?
    ) async throws -> MokunAPIService.SendMessageResult

    func cancelGeneration() async throws -> Bool
    func regenerateResponse(userMessageId: String, assistantMessageId: String) async throws -> Bool
    func editUserMessage(
        messageId: String,
        text: String,
        attachments: [String]?,
        commandHint: ComposerCommandHint?,
        chatMcpServers: [String]?,
        keepOriginalAttachments: Bool,
        goal: Bool,
        sessionId: String?
    ) async throws -> MokunAPIService.SendMessageResult
    func clearComposerQueue(id: String?) async throws -> Bool
    func updateComposerQueue(id: String?, text: String) async throws -> Bool
    func steerComposerQueue(id: String) async throws -> MokunAPIService.SteerComposerQueueResult
    func setApprovalMode(
        _ mode: ApprovalMode,
        sessionId: String?
    ) async throws -> MokunAPIService.SetApprovalModeResult
}

extension MokunAPIService: MokunAPIClient {}

/// Which connection pool an `/api/action` call rides. Mirrors
/// `contracts/ipc-control-lane-methods.json` (runtime `IPC_CONTROL_LANE_METHODS`);
/// `IpcControlLaneContractTests` asserts the two are equal.
enum IpcActionLane {
    static let controlMethods: Set<String> = [
        "cancel",
        "resolvePermission",
        "resolveUserInput",
        "steerComposerQueue",
        "clearComposerQueue"
    ]

    /// The runtime holds control actions to a 10 s deadline of its own.
    static let controlTimeout: TimeInterval = 15

    static func isControl(_ method: String) -> Bool {
        controlMethods.contains(method)
    }

    static func controlConfiguration() -> URLSessionConfiguration {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = controlTimeout
        config.httpMaximumConnectionsPerHost = 2
        return config
    }

    /// The browser pane's live view: the frame long poll
    /// (`GET /api/browser-pane/frame`, always on `liveViewSession`) plus one
    /// input action at a time — both single-flight in `BrowserPaneStore`.
    /// Client-side only — the runtime bounds the long poll itself.
    static let liveViewMethods: Set<String> = ["browserPaneInput"]

    static func isLiveView(_ method: String) -> Bool {
        liveViewMethods.contains(method)
    }

    static func liveViewConfiguration() -> URLSessionConfiguration {
        controlConfiguration()
    }

    /// The terminal: every tab holds one long read open and sends its keys.
    /// A pool of its own, so open tabs never use up the connections the chat
    /// needs and a busy chat never holds back a keystroke.
    static let terminalMethods: Set<String> = [
        "readInspectorShellTask",
        "writeInspectorShellTask",
        "resizeInspectorShellTask"
    ]

    static func isTerminal(_ method: String) -> Bool {
        terminalMethods.contains(method)
    }

    static func terminalConfiguration() -> URLSessionConfiguration {
        let config = URLSessionConfiguration.default
        // Above `TerminalSession.readWaitMs`, which the runtime answers within.
        config.timeoutIntervalForRequest = 30
        // One read per tab plus its writes; loopback connections cost next to nothing.
        config.httpMaximumConnectionsPerHost = 32
        return config
    }
}

extension MokunAPIService {
    /// The one place that picks an action's connection pool.
    func actionSession(for method: String) -> URLSession {
        if IpcActionLane.isControl(method) { return controlSession }
        if IpcActionLane.isTerminal(method) { return terminalSession }
        return IpcActionLane.isLiveView(method) ? liveViewSession : session
    }

    /// `send`, and once more when the runtime refused it because it is shutting down and a successor took
    /// its place. Nothing ran in the refusing runtime, so any request may go again.
    func sendingOnceMoreToSuccessor<T: Sendable>(_ send: () async throws -> T) async throws -> T {
        let port = URL(string: baseURL)?.port
        do {
            return try await send()
        } catch APIError.runtimeEnding(let message) {
            guard let port, await replaceEndingRuntime?(port) == true else { throw APIError.runtimeEnding(message) }
            return try await send()
        }
    }

    func performActionRaw(
        method: String,
        params: [String: Any],
        sessionId: String? = nil,
        timeout: TimeInterval? = nil
    ) async throws -> Any? {
        let data = try await performActionData(method: method, params: params, sessionId: sessionId, timeout: timeout)
        let response = try decoder.decode(IpcResponse.self, from: data)

        if let error = response.error {
            throw APIError.rejected(error.message, reason: error.reason)
        }

        return response.result?.value
    }

    /// Keep transport separate from response decoding so large typed results can
    /// be decoded off the main actor without routing through `AnyCodable`.
    ///
    /// `sessionId` overrides the envelope's conversation for a session-scoped
    /// method (e.g. a parked ask resolved for the chat that asked); the default
    /// is the displayed chat. `timeout` replaces the lane's wait for an action
    /// that answers only once its long work is done.
    func performActionData(
        method: String,
        params: [String: Any],
        sessionId: String? = nil,
        timeout: TimeInterval? = nil
    ) async throws -> Data {
        // Read once: a successor runtime may show another chat by the time a request goes again.
        let session = sessionId ?? displayedSessionId
        return try await sendingOnceMoreToSuccessor {
            try await postAction(method: method, params: params, sessionId: session, timeout: timeout)
        }
    }

    private func postAction(
        method: String,
        params: [String: Any],
        sessionId: String?,
        timeout: TimeInterval?
    ) async throws -> Data {
        guard !baseURL.isEmpty, let url = URL(string: "\(baseURL)/api/action") else {
            throw APIError.invalidURL
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(authToken, forHTTPHeaderField: "X-Mokun-Token")
        HostTimeZoneHeader.apply(to: &request)
        if let timeout { request.timeoutInterval = timeout }

        let body = IpcActionEnvelope.body(
            id: UUID().uuidString,
            method: method,
            params: params,
            sessionId: sessionId
        )

        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        // The write may have landed even when the answer is an error, and a list
        // fetched before it is stale either way.
        defer { invalidatePanelFlights(afterWrite: method) }
        let (data, response) = try await actionSession(for: method).data(for: request)
        if let http = response as? HTTPURLResponse,
           let failure = APIError.fromHTTP(status: http.statusCode, body: data) {
            throw failure
        }
        return data
    }
}
