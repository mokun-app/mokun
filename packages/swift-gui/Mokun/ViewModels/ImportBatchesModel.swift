// ViewModels/ImportBatchesModel.swift
// The imports already made (Settings › Memory & search): one row per batch, the learning pass in
// flight, and the undo that removes exactly what a batch created.

import Foundation
import Observation

@MainActor
@Observable
final class ImportBatchesModel {
    private(set) var status: ImportStatus?
    private(set) var failure: String?
    var undoCandidate: ImportBatch?
    var showUndoConfirm = false

    private var pollTask: Task<Void, Never>?

    /// Reads the batches; while a learning pass runs it reads again until the pass is done.
    func refresh(apiService: MokunAPIService) {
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

    func undo(_ batch: ImportBatch, apiService: MokunAPIService) async {
        failure = nil
        do {
            let result = try await apiService.undoImport(batchId: batch.batchId)
            if !result.success { failure = result.error }
        } catch {
            failure = error.localizedDescription
        }
        refresh(apiService: apiService)
    }

    static func undoMessage(_ batch: ImportBatch) -> String {
        let list = ImportCountText.list(ImportCounts(
            memories: batch.counts.memories, projects: batch.counts.projects, files: 0, chats: batch.counts.chats
        ))
        return String(localized: "Mokun removes \(list) it brought in. Your own chats stay.", comment: "Import undo confirmation; the argument is a list of counts such as 5 memories and 3 projects")
    }
}
