import Foundation

/// What a `statePatch` frame says about itself: the baseline revision it was
/// diffed against, the one it produces, and the chat it belongs to.
public struct StatePatchStamp: Equatable, Sendable {
    public var rev: Int?
    public var baseRev: Int?
    public var sessionId: String?

    public init(rev: Int? = nil, baseRev: Int? = nil, sessionId: String? = nil) {
        self.rev = rev
        self.baseRev = baseRev
        self.sessionId = sessionId
    }

    public init(envelope json: [String: Any]) {
        self.init(
            rev: json["rev"] as? Int,
            baseRev: json["baseRev"] as? Int,
            sessionId: json["sessionId"] as? String
        )
    }
}

/// The revision of the runtime's patch baseline this client holds.
///
/// Patches are diffs against the previous frame, so one the client did not
/// apply (decode failure, the switch gate, an HTTP state replace) leaves every
/// later append on the wrong base. The runtime numbers its frames; a patch is
/// applied only when it names the revision held here and this chat, otherwise
/// the client drops patches and asks for a full frame until one arrives.
/// A runtime without revisions sends no stamp and everything applies as before.
public struct StateStreamRevision: Sendable {
    public enum Verdict: Equatable, Sendable {
        case apply
        /// Out of step: drop, and ask the runtime for the baseline now.
        case dropAndResync
        /// Still waiting for the full frame already asked for.
        case drop
    }

    /// Header the runtime names the patch-baseline revision of `/api/state` in.
    public static let header = "X-Mokun-State-Rev"

    /// What a client sends on the socket to get the baseline as a full `state` frame.
    public static let resyncRequest = #"{"type":"resync"}"#

    /// Minimum wait before a lost resync request is repeated.
    public static let resyncRetryInterval: TimeInterval = 2

    public private(set) var rev: Int?
    public private(set) var awaitingFullFrame = false
    private var lastRequestAt: Date?

    public init() {}

    /// A full frame (WebSocket `state`, or the HTTP snapshot with its header) is the new base.
    public mutating func adoptFull(rev: Int?) {
        self.rev = rev
        awaitingFullFrame = false
        lastRequestAt = nil
    }

    /// A fresh socket opens with its own full frame.
    public mutating func reset() { adoptFull(rev: nil) }

    /// Whether an HTTP snapshot answered from an older baseline than the one held. Revisions only
    /// grow within one runtime, so such a snapshot predates patches already applied and replacing
    /// them with it would undo a change no later patch repeats (a run that started meanwhile).
    public func predates(fullRev: Int?) -> Bool {
        guard let fullRev, let rev, !awaitingFullFrame else { return false }
        return fullRev < rev
    }

    public mutating func judge(_ stamp: StatePatchStamp, currentSessionId: String?, now: Date = Date()) -> Verdict {
        guard let baseRev = stamp.baseRev else { return awaitingFullFrame ? .drop : .apply }
        let inStep = baseRev == rev && (stamp.sessionId == nil || stamp.sessionId == currentSessionId)
        if inStep, !awaitingFullFrame {
            rev = stamp.rev ?? rev
            return .apply
        }
        awaitingFullFrame = true
        if let last = lastRequestAt, now.timeIntervalSince(last) < Self.resyncRetryInterval { return .drop }
        lastRequestAt = now
        return .dropAndResync
    }
}
