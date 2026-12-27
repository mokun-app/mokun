// APIError.swift
// What a call to the runtime can fail with, and how an IPC error reads as one.

import Foundation

enum APIError: Error, LocalizedError, Equatable {
    case invalidURL
    case serverError(String)
    /// The runtime does not know the method (`reason: "unknown_action"`).
    case unknownAction(String)
    /// The runtime is shutting down and ran nothing of the request (`reason: "runtime_ending"`).
    case runtimeEnding(String)
    case decodingError
    case unauthorized(String)
    case rateLimited(String)
    case httpStatus(Int, String)
    /// The runtime's deadline answered before the action finished; it may still complete.
    case outcomeUnknown(String)

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return String(localized: "Invalid URL")
        case .serverError(let message), .unknownAction(let message), .runtimeEnding(let message):
            return String(localized: "Server error: \(message)")
        case .decodingError:
            return String(localized: "Failed to decode response")
        case .unauthorized(let message), .rateLimited(let message):
            return message
        case .httpStatus(let status, let message):
            return String(localized: "HTTP \(status): \(message)")
        case .outcomeUnknown:
            return String(localized: "The runtime did not answer in time. The action may still complete.")
        }
    }

    /// A failure that does not say whether the action ran: a gateway deadline, a timeout or a dropped connection.
    static func isOutcomeUnknown(_ error: Error) -> Bool {
        if let api = error as? APIError, case .outcomeUnknown = api { return true }
        guard let url = error as? URLError else { return false }
        return [.timedOut, .networkConnectionLost].contains(url.code)
    }

    /// An action the runtime rejected, as its IPC error says it.
    static func rejected(_ message: String, reason: String?) -> APIError {
        switch reason {
        case "unknown_action": .unknownAction(message)
        case "runtime_ending": .runtimeEnding(message)
        default: .serverError(message)
        }
    }

    /// Maps a non-2xx response to a typed error. The runtime answers
    /// `{ "error": "<text>" }` for rejected auth and bad requests; a body that
    /// is not that envelope falls back to the status code.
    static func fromHTTP(status: Int, body: Data) -> APIError? {
        guard !(200..<300).contains(status) else { return nil }
        if status == 504 {
            return .outcomeUnknown(HTTPURLResponse.localizedString(forStatusCode: status))
        }
        let object = try? JSONSerialization.jsonObject(with: body) as? [String: Any]
        // An action failure answers a full IPC envelope whose `error` is an object.
        if let envelope = object?["error"] as? [String: Any], let message = envelope["message"] as? String {
            return rejected(message, reason: envelope["reason"] as? String)
        }
        let message = (object?["error"] as? String) ?? HTTPURLResponse.localizedString(forStatusCode: status)
        switch status {
        case 401, 403: return .unauthorized(message)
        case 429: return .rateLimited(message)
        default: return .httpStatus(status, message)
        }
    }
}

extension APIError {
    /// The runtime does not know the method (an older runtime): callers fall
    /// back or hide the feature. A runtime that sends no `reason` is read by
    /// the router's own protocol text, not prose.
    static func isUnknownAction(_ error: Error) -> Bool {
        switch error {
        case APIError.unknownAction: return true
        case APIError.serverError(let message): return message.hasPrefix("Unknown action")
        default: return false
        }
    }
}
