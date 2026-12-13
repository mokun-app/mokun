// DesignTabStore+Import.swift
// Importing a design system: one run at a time, from the pick to its end. The
// runtime says what it is doing (`designSystemImportProgress`, fed in by
// `DesignShellWiring`); the dialog over the shell shows `importRun`.

import Foundation

extension DesignTabStore {
    /// Imports a picked folder, `.zip`, Markdown, Figma or PowerPoint file into
    /// the runtime's design-system library, so it is offered next to the pack
    /// systems for every new design. Returns the new system's id to select; a
    /// failure stays in the dialog and on the overview with the reason.
    func importDesignSystem(from url: URL) async -> String? {
        guard let client, !isImporting else { return nil }
        importDismissal?.cancel()
        importRun = DesignImportRun(sourceName: Self.importSourceName(url))
        importError = nil
        do {
            let imported = try await client.importDesignSystem(path: url.path)
            await reloadCatalog()
            importRun?.warnings = imported.warnings
            importRun?.outcome = .finished(systemId: imported.id)
            // Notes stay until Close; a clean import leaves by itself.
            if imported.warnings.isEmpty { scheduleFinishedImportDismissal() }
            return imported.id
        } catch {
            let reason = DesignFailure.text(error)
            importError = String(localized: "“\(url.lastPathComponent)” was not imported: \(reason)")
            importRun?.outcome = .failed(reason)
            return nil
        }
    }

    /// The runtime's latest record of the import in flight (nil between imports).
    /// Records that arrive after the import ended, or that nobody here started,
    /// change nothing.
    func noteImportProgress(_ progress: DesignImportProgress?) {
        guard let progress, isImporting else { return }
        importRun?.progress = progress
    }

    /// The dialog's Close after a failure.
    func dismissImport() {
        importDismissal?.cancel()
        importRun = nil
    }

    /// An import that has ended has nothing left to show once its dialog is
    /// hidden by something other than Close; a running one keeps its run.
    func dismissEndedImport() {
        guard let run = importRun, !run.isRunning else { return }
        dismissImport()
    }

    /// A finished import leaves the dialog once it has shown that it is done;
    /// Reduce Motion changes the animation, not this hold.
    func dismissFinishedImport() {
        importDismissal?.cancel()
        if case .finished = importRun?.outcome { importRun = nil }
    }

    private func scheduleFinishedImportDismissal() {
        importDismissal = Task { [weak self] in
            guard let hold = self?.importFinishedHold else { return }
            try? await Task.sleep(for: hold)
            guard !Task.isCancelled else { return }
            self?.dismissFinishedImport()
        }
    }

    /// The picked item's name: a file without its extension, a folder as it is called.
    nonisolated static func importSourceName(_ url: URL) -> String {
        url.hasDirectoryPath ? url.lastPathComponent : url.deletingPathExtension().lastPathComponent
    }
}
