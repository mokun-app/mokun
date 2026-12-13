import Foundation
import Observation

/// State of the Office rendering pack row: loads the status, starts the
/// download only after the user confirmed the sizes, polls progress.
@MainActor
@Observable
final class OfficePackSettingsModel {
    private(set) var status: OfficePackStatus?
    private(set) var failure: String?
    var confirmingInstall = false
    private let reads = LatestTaskSlot()
    private let mutations = SerialTaskQueue()

    func load(_ api: OfficePackManaging) {
        reads.start { [weak self] isCurrent in
            await self?.refresh(api, isCurrent: isCurrent)
        }
    }

    /// Runs only from the confirmation dialog — the download is the user's decision.
    func install(_ api: OfficePackManaging) {
        reads.cancel()
        mutations.enqueue { [weak self] in
            do {
                self?.status = try await api.installOfficeRenderingPack()
                self?.failure = nil
            } catch {
                if !Task.isCancelled { self?.failure = error.localizedDescription }
            }
            self?.reads.start { [weak self] isCurrent in await self?.followInstall(api, isCurrent: isCurrent) }
        }
    }

    func remove(_ api: OfficePackManaging) {
        reads.cancel()
        mutations.enqueue { [weak self] in
            do {
                self?.status = try await api.removeOfficeRenderingPack()
            } catch {
                if !Task.isCancelled { self?.failure = error.localizedDescription }
            }
        }
    }

    func cancelPendingWork() {
        reads.cancel()
        mutations.cancelAll()
    }

    private func refresh(_ api: OfficePackManaging, isCurrent: @MainActor () -> Bool) async {
        do {
            let next = try await api.officeRenderingPack()
            guard isCurrent() else { return }
            status = next
            failure = nil
        } catch {
            guard isCurrent() else { return }
            failure = error.localizedDescription
        }
        if status?.installing == true { await followInstall(api, isCurrent: isCurrent) }
    }

    /// Polls while the download runs. A failed read keeps the last status and backs off; the poll ends after a
    /// run of failures, with the reason shown.
    private func followInstall(_ api: OfficePackManaging, isCurrent: @MainActor () -> Bool) async {
        var backoff = PollBackoff(start: .seconds(1), ceiling: .seconds(8), failureLimit: 8)
        while isCurrent(), status?.installing == true {
            try? await Task.sleep(for: backoff.wait)
            guard isCurrent() else { return }
            do {
                let next = try await api.officeRenderingPack()
                guard isCurrent() else { return }
                status = next
                backoff.answered(progressed: true)
            } catch {
                guard isCurrent() else { return }
                if backoff.failed() {
                    failure = error.localizedDescription
                    return
                }
            }
        }
    }

    // MARK: - Copy (pure, tested)

    nonisolated static func sizeText(_ bytes: Int) -> String {
        ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file)
    }

    /// "Download 299 MB · needs about 843 MB on disk"
    nonisolated static func costLine(_ status: OfficePackStatus) -> String {
        let download = sizeText(status.downloadBytes)
        let disk = sizeText(status.diskBytes)
        return String(localized: "Download \(download) · needs about \(disk) on disk")
    }

    /// A LibreOffice outside the pack renders already: no download is offered.
    nonisolated static func usesSystem(_ status: OfficePackStatus) -> Bool {
        !status.installed && status.systemSoffice != nil
    }

    nonisolated static func stateLine(_ status: OfficePackStatus) -> String {
        if status.installing {
            let received = status.received ?? 0
            let total = max(status.total ?? status.downloadBytes, 1)
            let percent = Int((Double(received) / Double(total) * 100).rounded())
            let size = sizeText(total)
            return String(localized: "Downloading… \(percent) % of \(size)")
        }
        if status.installed { return String(localized: "Installed (LibreOffice \(status.version)).") }
        if status.systemSoffice != nil { return String(localized: "Uses the LibreOffice installed on this Mac.") }
        if !status.supported { return String(localized: "No download for this Mac. Install LibreOffice yourself, for example from libreoffice.org, and reopen Settings.") }
        if let error = status.error { return String(localized: "The last install failed: \(error)") }
        return String(localized: "Not installed.")
    }
}
