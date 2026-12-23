import Foundation

/// Tells the Mac this phone is leaving (`revokeOwnDevice`: the Mac reads who from the token), so the
/// token stops working there too. Best effort: the phone forgets the Mac whether or not it answers.
enum HostSignOut {
    static let method = "revokeOwnDevice"

    static func request(origin: String, token: String) -> URLRequest? {
        guard let base = URL(string: origin) else { return nil }
        var request = URLRequest(url: base.appendingPathComponent("api/action"))
        request.httpMethod = "POST"
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(
            withJSONObject: CompanionAPI.actionEnvelope(method: method, params: [:]))
        return request
    }

    /// Tries the saved origins in order, over a pinned connection of its own, until one answers.
    static func send(to host: CompanionHost, token: String) {
        guard !host.needsPairing, !token.isEmpty else { return }
        let requests = ([host.baseURL] + host.alternateURLs).compactMap { request(origin: $0, token: token) }
        let fingerprint = host.fingerprint
        Task.detached {
            let pin = PinnedSessionDelegate()
            pin.pin(fingerprint)
            let session = URLSession(configuration: .ephemeral, delegate: pin, delegateQueue: nil)
            defer { session.finishTasksAndInvalidate() }
            for request in requests {
                if (try? await session.data(for: request)) != nil { return }
            }
        }
    }
}
