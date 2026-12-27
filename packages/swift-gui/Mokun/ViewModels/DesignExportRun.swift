// DesignExportRun.swift
// One export of a design page, as every surface that offers Export runs it:
// the Design tab's Share panel (`DesignTabStore.export`) and the chat Canvas
// (`ChatCanvasExporter`). The save panel comes first (no spinner under a modal
// panel), then the runtime makes the file (`/api/artifacts/…?export=`) and it
// is written where the user chose. The wording of the progress line and of the
// confirmation lives here once; the runtime words the remark on what the file
// could not carry.

import AppKit
import Foundation

/// A finished export: the file and the runtime's report-only remark about it.
struct DesignExportFile: Equatable {
    var data: Data
    var note: String? = nil

    /// `X-Mokun-Export-Note-Text`: the remark in this app's language, percent-encoded UTF-8.
    static func noteText(_ header: String?) -> String? {
        header?.removingPercentEncoding.flatMap { $0.isEmpty ? nil : $0 }
    }
}

/// A written export and what the runtime reported about it.
struct DesignSavedExport: Equatable {
    let url: URL
    let note: String?

    /// "Saved “name”", then the runtime's note.
    var text: String {
        let saved = String(localized: "Saved “\(url.lastPathComponent)”")
        return [saved, note].compactMap { $0 }.joined(separator: " · ")
    }
}

@MainActor
enum DesignExportRun {
    /// Asks where to save, then fetches the export and writes it. `willFetch`
    /// runs once the user has chosen (the spinner starts there). Returns nil
    /// when the panel was cancelled or the task ended meanwhile; a recording
    /// runs for `duration` in `device`, stills ignore both.
    static func save(
        _ format: DesignExportFormat,
        sessionId: String,
        ref: String,
        duration: DesignRecordingDuration,
        device: String,
        client: any DesignTabClient,
        chooseSaveURL: @MainActor (String) async -> URL?,
        willFetch: @MainActor () -> Void
    ) async throws -> DesignSavedExport? {
        guard let url = await chooseSaveURL(format.fileName(for: ref)), !Task.isCancelled else { return nil }
        willFetch()
        let file = try await client.exportDesignArtifact(
            sessionId: sessionId, ref: ref, format: format,
            duration: format.isRecording ? duration.seconds : nil, device: format.isRecording ? device : nil
        )
        try file.data.write(to: url, options: .atomic)
        return DesignSavedExport(url: url, note: file.note)
    }

    /// "Reveal in Finder" after a save.
    static func reveal(_ url: URL) {
        NSWorkspace.shared.activateFileViewerSelecting([url])
    }

    /// The status line while an export runs: what is being made, and for a
    /// recording how long it runs.
    static func progressText(format: DesignExportFormat, duration: DesignRecordingDuration?) -> String {
        let label = format.label
        guard format.isRecording else { return String(localized: "Exporting \(label)…") }
        if let seconds = duration?.seconds {
            return String(localized: "Recording \(label) · \(seconds) s…")
        }
        return String(localized: "Recording \(label)…")
    }
}
