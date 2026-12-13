import Foundation

enum ChatActionOutcome {
    /// `nil` when the runtime accepted the action; otherwise the text to show.
    /// The runtime answers `{success:false, reason}` for a refusal, so the reason
    /// is shown instead of a generic failure.
    static func failureMessage(raw: Any?, fallback: String) -> String? {
        guard let result = raw as? [String: Any], let success = result["success"] as? Bool else {
            return fallback
        }
        if success { return nil }
        let reason = (result["reason"] as? String) ?? (result["error"] as? String)
        return reason.flatMap { $0.isEmpty ? nil : $0 } ?? fallback
    }
}

extension MokunAPIService {
    /// Runs `method` and returns the failure text to toast, or nil on success.
    func performUserAction(method: String, params: [String: Any] = [:], fallback: String) async -> String? {
        do {
            let raw = try await performActionRaw(method: method, params: params)
            return ChatActionOutcome.failureMessage(raw: raw, fallback: fallback)
        } catch {
            return error.localizedDescription
        }
    }
}
