import MokunGUIKit
import Foundation

/// Reads the chat runtime's `agentsStatus` by a direct `getAgentsStatus` call, whatever surface the
/// app shows. The pushed state only carries the active runtime's status, so a launch in Code mode
/// would otherwise lose the keep-alive and the menu bar.
enum AgentStatusProbe {
    /// How often the chat runtime is asked while another surface is active and something is scheduled or waiting. @provenance design: the status only gates keep-alive, the menu bar and the waiting notifications, so a few seconds of lag is invisible and the call is a cheap in-memory read.
    static let pollInterval: Duration = .seconds(5)
    /// How often it is asked (or the app checked for being active again) while the last status had nothing scheduled or waiting. @provenance design: with no schedule there is nothing to keep alive; a new agent shows within this time or when the Agents page saves it.
    static let idleInterval: Duration = .seconds(30)

    /// One step of the probe loop: whether to ask now and how long to wait after.
    struct Step: Equatable {
        var fetch: Bool
        var next: Duration
    }

    /// Something to watch: a schedule or folder trigger keeps the app alive, or a run waits for the user.
    static func step(appActive: Bool, last: AgentsStatus?) -> Step {
        if last?.keepAlive == true || last?.waiting.isEmpty == false { return Step(fetch: true, next: pollInterval) }
        return Step(fetch: appActive, next: idleInterval)
    }

    /// What one probe leaves behind: the status the app acts on, the misses in a row, the wait before the next.
    struct Settled: Equatable {
        var status: AgentsStatus?
        var misses: Int
        var next: Duration
    }

    /// Misses in a row after which the last answer is dropped. @provenance design: one failed call is a slow runtime or a restart; two five seconds apart is a runtime that is gone.
    static let missesToClear = 2

    /// The probe's answer folded into what is kept: a miss keeps the last status (and asks again soon) until
    /// `missesToClear` in a row; an answer resets the count.
    static func settle(fetched: AgentsStatus?, kept: AgentsStatus?, misses: Int, appActive: Bool) -> Settled {
        if let fetched {
            return Settled(status: fetched, misses: 0, next: step(appActive: appActive, last: fetched).next)
        }
        let count = misses + 1
        let status = count >= missesToClear ? nil : kept
        let next = status == nil ? step(appActive: appActive, last: nil).next : pollInterval
        return Settled(status: status, misses: count, next: next)
    }

    /// The loop restarts only when this changes: the surface or the chat runtime it asks (pool entry).
    static func restartKey(chatIsActive: Bool, chatRuntime: (port: Int, token: String)?) -> String {
        chatIsActive ? "chat" : "other|\(chatRuntime.map { "\($0.port)|\($0.token)" } ?? "none")"
    }

    static func request(port: Int, token: String) -> URLRequest? {
        request(port: port, token: token, method: "getAgentsStatus", params: [:], sessionId: nil)
    }

    /// One `/api/action` call to the chat runtime at `port`.
    static func request(port: Int, token: String, method: String, params: [String: Any], sessionId: String?, timeout: TimeInterval = 4) -> URLRequest? {
        guard let url = URL(string: "http://127.0.0.1:\(port)/api/action") else { return nil }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = timeout
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        request.setValue(UiLocaleHeader.value(), forHTTPHeaderField: UiLocaleHeader.name)
        HostTimeZoneHeader.apply(to: &request)
        let body = IpcActionEnvelope.body(id: UUID().uuidString, method: method, params: params, sessionId: sessionId)
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return request
    }

    /// The `result` of an action response as a status; nil for an error or another shape.
    static func decode(_ data: Data) -> AgentsStatus? {
        guard let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let result = object["result"], JSONSerialization.isValidJSONObject(result),
              let json = try? JSONSerialization.data(withJSONObject: result)
        else { return nil }
        return try? JSONDecoder().decode(AgentsStatus.self, from: json)
    }

    static func fetch(port: Int, token: String) async -> AgentsStatus? {
        guard let request = request(port: port, token: token),
              let (data, _) = try? await URLSession.shared.data(for: request)
        else { return nil }
        return decode(data)
    }
}
