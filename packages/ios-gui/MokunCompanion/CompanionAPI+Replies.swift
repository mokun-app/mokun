import Foundation

// What a reply of the Mac answered. Reply shapes are all-optional, so a refusal body decodes into one as
// an empty answer unless it is turned away here first.
extension CompanionAPI {
    /// The reply's body as `T`; nil when it answers nothing: a status other than 200, or an error envelope
    /// (`error` is a string from the gateway, an object from the runtime).
    nonisolated static func answer<T: Decodable>(_ type: T.Type, from data: Data, status: Int) -> T? {
        guard status == 200, !carriesError(data) else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }

    /// Whether a body is an error envelope, whatever shape its `error` has.
    nonisolated static func carriesError(_ data: Data) -> Bool {
        (try? JSONDecoder().decode(ReplyErrorProbe.self, from: data))?.failed == true
    }

    /// Whether the status says the request was not taken: no runtime behind the gateway (502, 503, 504)
    /// or too many attempts (429). The request can wait and go later.
    nonisolated static func isNotTaken(status: Int?) -> Bool {
        status.map { [429, 502, 503, 504].contains($0) } ?? false
    }

    /// Whether a runtime that is shutting down refused the request (`reason: "runtime_ending"`): nothing
    /// ran, and the computer is not reachable until its successor is up.
    nonisolated static func isRuntimeEnding(_ data: Data, status: Int) -> Bool {
        struct Reply: Decodable {
            struct Refusal: Decodable { let reason: String? }
            let error: Refusal?
        }
        return status == 503 && (try? JSONDecoder().decode(Reply.self, from: data))?.error?.reason == "runtime_ending"
    }

    /// The chats a `listSessions` reply names; nil when it names no list, which is not an empty one.
    nonisolated static func listedSessions(fromReply data: Data, status: Int) -> [SessionSummary]? {
        listReply(fromReply: data, status: status)?.sessions
    }

    /// The whole answer of `listSessions`, with the chats it names as unlisted.
    nonisolated static func listReply(fromReply data: Data, status: Int) -> SessionsResult? {
        struct Wrapper: Decodable { let result: SessionsResult? }
        return answer(Wrapper.self, from: data, status: status)?.result
    }

    /// The chats of `before` that a new list says are gone: neither listed nor `unlisted`. Without
    /// `unlisted` (an older Mac) the row says whether its absence means that.
    nonisolated static func droppedChats(
        _ before: [SessionSummary], listed: Set<String>, unlisted: [String]?
    ) -> Set<String> {
        guard let unlisted else {
            return Set(before.filter(\.leavesListOnlyWhenGone).map(\.id)).subtracting(listed)
        }
        return Set(before.map(\.id)).subtracting(listed).subtracting(unlisted)
    }
}

/// Whether a body carries a non-null `error`, of whatever shape.
private struct ReplyErrorProbe: Decodable {
    let failed: Bool

    private enum CodingKeys: String, CodingKey { case error }

    init(from decoder: any Decoder) throws {
        let body = try decoder.container(keyedBy: CodingKeys.self)
        failed = try body.contains(.error) && !body.decodeNil(forKey: .error)
    }
}
