// RuntimeKeySeed.swift
// Hands a runtime the provider keys right after it starts.

import Foundation

/// Provider keys live only in the Keychain and in the memory of a runtime the Mac handed them to; the
/// runtime's settings on disk keep them blank. The window's API client hands them to the runtime it is
/// attached to, so every runtime the Mac starts on its own — a background code runtime for agents, one
/// the phone woke — would run without them and fail every model call.
/// Each of those gets the keys here, once, through its own `/api/action` with its own token.
enum RuntimeKeySeed {
    /// Reads the runtime's settings, fills the blank key fields from the Keychain and writes them back.
    /// False when the runtime did not take them (the next attach of the window retries for its runtime).
    @discardableResult
    static func seed(baseURL: URL, token: String, session: URLSession = .shared) async -> Bool {
        guard let current = await RuntimeActionCall.run("getSettings", params: [:], baseURL: baseURL, token: token, session: session)
                as? [String: Any]
        else { return false }
        let filled = KeychainService.inject(into: current)
        let answer = await RuntimeActionCall.run(
            "updateSettings", params: ["settings": MokunAPIService.withoutFlatProviderFields(filled)], baseURL: baseURL, token: token, session: session
        )
        return answer != nil
    }
}

/// One `/api/action` call to a runtime the window is not connected to.
enum RuntimeActionCall {
    /// The `result` on success, nil on any failure.
    static func run(
        _ method: String, params: [String: Any], baseURL: URL, token: String, session: URLSession = .shared,
        timeout: TimeInterval? = nil
    ) async -> Any? {
        var request = URLRequest(url: baseURL.appendingPathComponent("api/action"))
        if let timeout { request.timeoutInterval = timeout }
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        let body: [String: Any] = ["id": UUID().uuidString, "method": method, "params": params]
        guard let payload = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        request.httpBody = payload
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let envelope = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              envelope["error"] == nil
        else { return nil }
        return envelope["result"] ?? [String: Any]()
    }
}
