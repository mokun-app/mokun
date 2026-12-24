// ViewModels/ImportBatchesModel.swift
// The imports already made (Settings › Import data): one row per batch, the learning pass in
// flight, and the undo that removes exactly what a batch created.

import Foundation
import Observation

/// The runtime calls of the batch list. Injected so the model is testable without IPC.
@MainActor
protocol ImportBatchesPort: AnyObject {
    func importStatus() async throws -> ImportStatus
    func undoImport(batchId: String) async throws -> ImportUndoResult
}

extension MokunAPIService: ImportBatchesPort {}

@MainActor
@Observable
final class ImportBatchesModel {
    private(set) var status: ImportStatus?
    private(set) var failure: String?
    /// What the last undo left in place. The batch leaves the list, so this is the only place that names it.
    private(set) var kept: ImportKept?
    var undoCandidate: ImportBatch?
    var showUndoConfirm = false

    private var pollTask: Task<Void, Never>?

    /// Reads the batches; while a learning pass runs it reads again until the pass is done.
    func refresh(apiService: ImportBatchesPort) {
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                if let next = try? await apiService.importStatus() { self.status = next }
                guard self.status?.learning != nil else { return }
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }

    func cancelPendingWork() {
        pollTask?.cancel()
        pollTask = nil
    }

    func askToUndo(_ batch: ImportBatch) {
        undoCandidate = batch
        showUndoConfirm = true
    }

    func undo(_ batch: ImportBatch, apiService: ImportBatchesPort) async {
        failure = nil
        kept = nil
        do {
            let result = try await apiService.undoImport(batchId: batch.batchId)
            if !result.success { failure = result.error }
            kept = result.kept
        } catch {
            failure = error.localizedDescription
        }
        refresh(apiService: apiService)
    }

    static func undoMessage(_ batch: ImportBatch) -> String {
        let list = ImportCountText.list(ImportCounts(
            memories: batch.counts.memories, projects: batch.counts.projects, files: 0, chats: batch.counts.chats
        ))
        return String(localized: "Mokun removes \(list) it brought in. Your own chats and imported chats you have continued stay.", comment: "Import undo confirmation; the argument is a list of counts such as 5 memories and 3 projects")
    }

    /// One line for the chats that stayed and one for the projects; a kind without any has no line.
    static func keptLines(_ kept: ImportKept) -> [String] {
        var lines: [String] = []
        if !kept.chats.isEmpty {
            let names = kept.chats.map { $0.title?.nilIfEmpty ?? String(localized: "Untitled chat") }
            lines.append(String(localized: "Kept because you continued them: \(names.formatted(.list(type: .and, width: .narrow)))", comment: "After undoing an import; the argument lists chat titles"))
        }
        if !kept.projects.isEmpty {
            let names = kept.projects.map { $0.name?.nilIfEmpty ?? String(localized: "Project") }
            lines.append(String(localized: "These projects stay: \(names.formatted(.list(type: .and, width: .narrow)))", comment: "After undoing an import; the argument lists project names"))
        }
        return lines
    }
}
