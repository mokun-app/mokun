import Foundation

/// Archiving and pinning a chat from its row.
extension SessionListViewModel {
    /// Archive is reversible in place: no confirm, an Undo on the toast (P8).
    /// A running chat keeps running; it only leaves the main list.
    func setArchived(
        _ session: SessionSummary,
        archived: Bool,
        apiService: MokunAPIService,
        appState: MokunAppState,
        offerUndo: Bool = true
    ) {
        let wasOpen = appState.selectedSessionId == session.id
        applyFiling(session, archived: archived, apiService: apiService, appState: appState) { [weak self] in
            // The runtime shows a new chat in its place.
            if archived, appState.selectedSessionId == session.id { appState.selectedSessionId = nil }
            guard offerUndo, let self else { return }
            appState.showToast(
                archived
                    ? String(localized: "\u{201C}\(SessionListCatalog.displayTitle(for: session))\u{201D} archived")
                    : String(localized: "Chat restored"),
                isError: false,
                actionTitle: String(localized: "Undo")
            ) { [weak self] in
                self?.setArchived(
                    session,
                    archived: !archived,
                    apiService: apiService,
                    appState: appState,
                    offerUndo: false
                )
                if wasOpen { Self.focusSession(id: session.id, apiService: apiService, appState: appState) }
            }
        }
    }

    func setPinned(_ session: SessionSummary, pinned: Bool, apiService: MokunAPIService, appState: MokunAppState) {
        applyFiling(session, pinned: pinned, apiService: apiService, appState: appState) {}
    }

    /// Optimistic filing, rolled back on failure; the runtime's list refresh
    /// (sessionListUpdated) then supplies the authoritative row and order.
    private func applyFiling(
        _ session: SessionSummary,
        archived: Bool? = nil,
        pinned: Bool? = nil,
        apiService: MokunAPIService,
        appState: MokunAppState,
        onSuccess: @escaping @MainActor () -> Void
    ) {
        let previousRow = sessions.first { $0.id == session.id }
        if let index = sessions.firstIndex(where: { $0.id == session.id }) {
            sessions[index] = sessions[index].filed(archived: archived, pinned: pinned)
        }
        Task {
            var failure: String?
            do {
                let ok: Bool
                if let archived {
                    ok = try await apiService.setSessionArchived(id: session.id, archived: archived)
                } else {
                    ok = try await apiService.setSessionPinned(id: session.id, pinned: pinned ?? false)
                }
                if !ok { failure = String(localized: "save a message in this chat first") }
            } catch {
                failure = error.localizedDescription
            }
            if let failure {
                if let previousRow, let index = sessions.firstIndex(where: { $0.id == session.id }) {
                    sessions[index] = previousRow
                }
                appState.showToast(String(localized: "Could not update chat — \(failure)"), isError: true)
            } else {
                onSuccess()
                scheduleLoadSessions(apiService: apiService, force: true)
            }
        }
    }
}
