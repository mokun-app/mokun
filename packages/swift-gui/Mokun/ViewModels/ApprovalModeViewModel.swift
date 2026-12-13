// ViewModels/ApprovalModeViewModel.swift
// State + actions for the composer approval-mode picker and "Approve plan".
// The runtime owns the mode (`approvalMode` on the state push); this model only
// holds the optimistic pick until the push confirms it.

import Foundation
import Observation

@MainActor
@Observable
final class ApprovalModeViewModel {
    /// Picked locally, not yet confirmed by a state push.
    private(set) var pendingMode: ApprovalMode?

    /// The mode the picker shows: the optimistic pick, else the runtime's.
    func displayedMode(runtime: ApprovalMode) -> ApprovalMode {
        pendingMode ?? runtime
    }

    /// The runtime confirmed a mode — drop the optimistic pick.
    func reconcile(runtime: ApprovalMode) {
        if pendingMode == runtime { pendingMode = nil }
    }

    /// A different chat is on screen; its mode comes from its own state.
    func reset() {
        pendingMode = nil
    }

    /// Returns a user-facing error message, or nil on success.
    func select(
        _ mode: ApprovalMode,
        runtime: ApprovalMode,
        client: any MokunAPIClient,
        sessionId: String?
    ) async -> String? {
        guard displayedMode(runtime: runtime) != mode else { return nil }
        pendingMode = mode
        do {
            let result = try await client.setApprovalMode(mode, sessionId: sessionId)
            guard result.success else {
                pendingMode = nil
                return Self.failureMessage(reason: result.reason)
            }
            return nil
        } catch {
            pendingMode = nil
            return String(localized: "Could not change the approval mode — \(error.localizedDescription)")
        }
    }

    static func failureMessage(reason: String?) -> String {
        guard let reason, !reason.isEmpty else { return String(localized: "Could not change the approval mode.") }
        return String(localized: "Could not change the approval mode — \(reason)")
    }
}
