// Services/MokunAPIService+Providers.swift
// IPC calls of the Providers pane that settings and the model list do not already cover.

import Foundation

/// The runtime's answer to `removeProvider`: the model chats continue with when the removed provider served them.
struct ProviderRemovalOutcome: Equatable {
    let switchedTo: (provider: String, model: String)?

    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.switchedTo?.provider == rhs.switchedTo?.provider && lhs.switchedTo?.model == rhs.switchedTo?.model
    }
}

extension MokunAPIService {
    /// Removes the provider's checked models, its custom slot and its place in the order. The caller has deleted
    /// the provider's key from the Keychain first.
    func removeProvider(_ provider: String) async throws -> ProviderRemovalOutcome {
        let result = try await performActionRaw(method: "removeProvider", params: ["provider": provider]) as? [String: Any]
        guard let result, result["ok"] as? Bool == true else { throw APIError.decodingError }
        guard let target = result["switchedTo"] as? [String: Any],
              let toProvider = target["provider"] as? String, let toModel = target["model"] as? String
        else { return ProviderRemovalOutcome(switchedTo: nil) }
        return ProviderRemovalOutcome(switchedTo: (toProvider, toModel))
    }
}
