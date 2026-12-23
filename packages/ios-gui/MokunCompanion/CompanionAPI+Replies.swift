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

    /// The chats a `listSessions` reply names; nil when it names no list, which is not an empty one.
    nonisolated static func listedSessions(fromReply data: Data, status: Int) -> [SessionSummary]? {
        struct Wrapper: Decodable { let result: SessionsResult? }
        return answer(Wrapper.self, from: data, status: status)?.result?.sessions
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
