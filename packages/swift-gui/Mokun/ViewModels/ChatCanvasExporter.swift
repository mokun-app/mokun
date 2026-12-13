// ChatCanvasExporter.swift
// Export for the chat Canvas's HTML page: the same run as the Design tab's
// Share panel (`DesignExportRun`), the formats the runtime lists for the page
// (`ChatPageRevisionStore.exports`). The file is saved wherever the user is
// by then; the confirmation or the failure applies only while the Canvas
// still shows the page it was started on (`DesignActionTarget`).

import Foundation
import Observation

@MainActor
@Observable
final class ChatCanvasExporter {
    private(set) var format: DesignExportFormat?
    private(set) var duration: DesignRecordingDuration?
    /// The popover's length choice for recordings.
    var recordingDuration: DesignRecordingDuration = .auto
    private(set) var notice: DesignNotice?
    private(set) var error: String?

    /// The page the Canvas shows now; the pane keeps it current.
    @ObservationIgnored var shown: DesignActionTarget?
    /// Where the save panel asks (tests answer without a modal panel).
    @ObservationIgnored var chooseSaveURL: @MainActor (String) async -> URL? = { await DesignTabStore.runSavePanel($0) }
    @ObservationIgnored private var task: Task<Void, Never>?

    var isExporting: Bool { task != nil }

    var progressText: String? {
        format.map { DesignExportRun.progressText(format: $0, duration: duration) }
    }

    /// Exports the shown page in `device` (a recording runs in that view). One at a time.
    func export(
        _ next: DesignExportFormat, of page: DesignActionTarget, device: String, using client: any DesignTabClient
    ) {
        guard task == nil, shown?.samePage(as: page) == true else { return }
        error = nil
        notice = nil
        let length = recordingDuration
        task = Task { [weak self] in
            guard let self else { return }
            defer {
                self.task = nil
                self.format = nil
                self.duration = nil
            }
            do {
                guard let saved = try await DesignExportRun.save(
                    next, sessionId: page.sessionId, ref: page.ref, duration: length, device: device,
                    client: client, chooseSaveURL: self.chooseSaveURL,
                    willFetch: {
                        self.format = next
                        self.duration = next.isRecording ? length : nil
                    }
                ) else { return }
                if page.samePage(as: self.shown) { self.notice = DesignNotice(text: saved.text, reveal: saved.url) }
            } catch {
                guard !Task.isCancelled, (error as? URLError)?.code != .cancelled, page.samePage(as: self.shown) else { return }
                self.error = DesignFailure.text(error)
            }
        }
    }

    func cancel() {
        task?.cancel()
    }

    func dismissNotice() { notice = nil }
    func dismissError() { error = nil }

    /// The Canvas moved to another page: its confirmation and failure do not follow.
    func pageChanged() {
        notice = nil
        error = nil
    }
}
