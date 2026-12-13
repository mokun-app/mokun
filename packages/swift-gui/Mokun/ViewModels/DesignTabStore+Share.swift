// DesignTabStore+Share.swift
// Share: the formats the runtime offers for the shown design, saved where
// the user picks with "Reveal in Finder" after; "Have it built as an app" (C7 — the
// user picks the code folder, the runtime writes the hand-off into it, the Code
// tab's composer there receives its prompt, nothing goes through the
// clipboard); and adding a design-system result to the library.

import AppKit
import Foundation

extension DesignTabStore {
    /// An export is under way, from the save panel to the written file (one at a time).
    var isExporting: Bool { preview.exportTask != nil }

    /// Asks where to save first (no spinner under a modal panel), then fetches
    /// the export from the runtime and writes it there. A recording runs for
    /// `duration` seconds (nil: the page's own length, decided by the runtime)
    /// in the preview's device view. The shown page is exported, and only
    /// while it is the current file.
    func export(_ format: DesignExportFormat, duration: DesignRecordingDuration = .auto) {
        guard actionLock() == nil, let page = shownPage, let client, !isExporting else { return }
        let started = actionTarget
        let device = preview.device.id
        previewError = nil
        notice = nil
        let runId = UUID()
        preview.exportRunId = runId
        preview.exportTask = Task { [weak self] in
            guard let self else { return }
            defer {
                if self.preview.exportRunId == runId {
                    self.preview.exportTask = nil
                    self.preview.exportRunId = nil
                    self.exportingFormat = nil
                    self.exportingDuration = nil
                }
            }
            do {
                guard let saved = try await DesignExportRun.save(
                    format, sessionId: page.sessionId, ref: page.ref, duration: duration, device: device,
                    client: client, chooseSaveURL: self.chooseSaveURL,
                    willFetch: {
                        self.exportingFormat = format
                        self.exportingDuration = format.isRecording ? duration : nil
                    }
                ) else { return }
                // The file is saved wherever the user is now; the confirmation belongs to the page it is about.
                if started?.samePage(as: self.actionTarget) == true {
                    self.notice = DesignNotice(text: saved.text, reveal: saved.url)
                }
            } catch {
                guard !Task.isCancelled, (error as? URLError)?.code != .cancelled,
                      started?.samePage(as: self.actionTarget) == true else { return }
                self.previewError = DesignFailure.text(error)
            }
        }
    }

    /// Stops the export under way (a recording runs for minutes).
    func cancelExport() {
        preview.exportTask?.cancel()
    }

    /// The status line while an export runs: what is being made, and for a
    /// recording how long it runs.
    var exportProgressText: String? {
        exportingFormat.map { DesignExportRun.progressText(format: $0, duration: exportingDuration) }
    }

    func revealNotice() {
        guard let url = notice?.reveal else { return }
        DesignExportRun.reveal(url)
    }

    static func runSavePanel(_ name: String) async -> URL? {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        return await withCheckedContinuation { continuation in
            panel.begin { response in
                continuation.resume(returning: response == .OK ? panel.url : nil)
            }
        }
    }

    /// "Have it built as an app": the runtime gathers the designs into the chosen code
    /// folder (`<target>/.mokun/design-handoff/`); its prompt waits for the Code
    /// tab's composer there. A refusal stays in the open picker. Returns
    /// the hand-off so the caller opens the Code tab on `target`.
    func prepareHandoff(projectId: String, target: URL) async -> DesignHandoff? {
        guard let client, !isPreparingHandoff else { return nil }
        isPreparingHandoff = true
        handoffPicker?.error = nil
        defer { isPreparingHandoff = false }
        do {
            let handoff = try await client.prepareDesignHandoff(projectId: projectId, target: target.path)
            // Keyed on the folder the Code tab opens (a runtime may echo it resolved).
            codeComposerPrefill = DesignCodePrefill(text: handoff.prompt, target: target.path)
            return handoff
        } catch {
            // The runtime's own reason, in the window that asked.
            if handoffPicker == nil {
                previewError = DesignFailure.text(error)
            } else {
                handoffPicker?.error = DesignFailure.text(error)
            }
            return nil
        }
    }

    /// Opens the picker: the code folder the Code tab would open first, then the recents.
    func openHandoffPicker(
        projectId: String,
        recents: [RecentProjectsStore.RecentProject],
        currentCodePath: String?
    ) {
        guard !isPreparingHandoff else { return }
        handoffPicker = DesignHandoffPicker(
            projectId: projectId,
            targets: DesignHandoffTarget.list(recents: recents, currentPath: currentCodePath)
        )
    }

    func closeHandoffPicker() {
        guard !isPreparingHandoff else { return }
        handoffPicker = nil
    }

    /// The Code tab's composer takes the hand-off prompt once (it stays a
    /// draft — the user reads it and sends), and only from the code runtime
    /// running in the hand-off's folder: a draft taken before that restart
    /// would be lost with the composer it went into.
    func takeCodeComposerPrefill(surface: MokunSurfaceMode, codeRuntimeFolder: URL?) -> String? {
        guard surface == .code, let prefill = codeComposerPrefill,
              RuntimeManager.sameFolder(codeRuntimeFolder, URL(fileURLWithPath: prefill.target)) else { return nil }
        codeComposerPrefill = nil
        return prefill.text
    }

    /// A design-system project's result into the library, beside imported systems.
    func addShownSystemToLibrary() {
        guard actionLock() == nil, let page = shownPage, let client, !isAddingToLibrary else { return }
        let started = actionTarget
        isAddingToLibrary = true
        previewError = nil
        notice = nil
        Task { [weak self] in
            defer { self?.isAddingToLibrary = false }
            do {
                let title = try await client.addDesignSystemToLibrary(ref: page.ref, sessionId: page.sessionId)
                await self?.reloadCatalog()
                guard started?.samePage(as: self?.actionTarget) == true else { return }
                self?.notice = DesignNotice(text: String(localized: "“\(title)” is in your design systems."))
            } catch {
                guard started?.samePage(as: self?.actionTarget) == true else { return }
                self?.previewError = DesignFailure.text(error)
            }
        }
    }
}
