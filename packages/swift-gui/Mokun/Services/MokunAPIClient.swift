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
}
