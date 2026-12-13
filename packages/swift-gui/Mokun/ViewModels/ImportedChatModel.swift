// ViewModels/ImportedChatModel.swift
// Which of the chats the window shows came from an import. The runtime marks them in the session
// list (`importedFrom`); the chat swaps its composer for a bar that continues them as a new chat.

import Foundation
import Observation

@MainActor
@Observable
final class ImportedChatModel {
    private var imported: [String: SessionSummary] = [:]
    private var checked: Set<String> = []

    /// The sidebar's cached list answers first, so a warm cache never shows the composer for a moment.
    func imported(for sessionId: String?, cached: [SessionSummary]?) -> SessionSummary? {
        guard let sessionId else { return nil }
        if let row = cached?.first(where: { $0.id == sessionId }) { return row.importedFrom != nil ? row : nil }
        return imported[sessionId]
    }

    /// Asks the list once per chat the cache does not hold; a chat that is not imported is not asked again.
    func load(sessionId: String?, cached: [SessionSummary]?, apiService: MokunAPIService) async {
        guard let sessionId, !sessionId.isEmpty, !checked.contains(sessionId) else { return }
        if cached?.contains(where: { $0.id == sessionId }) == true { return }
        guard let rows = try? await apiService.listSessions(allProjects: true) else { return }
        checked.insert(sessionId)
        if let row = rows.first(where: { $0.id == sessionId }), row.importedFrom != nil {
            imported[sessionId] = row
        }
    }
}
