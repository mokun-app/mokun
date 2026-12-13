import Foundation
import Observation

/// The working folder's recordings: loads what transcribing them would cost,
/// turns folder-wide transcription on only after the user confirmed the
/// estimate (Chat-Cowork-Folder-Parity Phase 12), and off again.
@MainActor
@Observable
final class FolderTranscriptionModel {
    private(set) var plan: FolderTranscriptionPlan?
    private(set) var failure: String?
    private(set) var busy = false
    var confirming = false
    private let reads = LatestTaskSlot()
    private let mutations = SerialTaskQueue()
    private var pendingChanges = 0

    func load(_ api: FolderTranscriptionManaging) {
        reads.start { [weak self] _ in await self?.refresh(api) }
    }

    /// Runs only from the confirmation dialog — the background work is the user's decision.
    func setEnabled(_ enabled: Bool, _ api: FolderTranscriptionManaging) {
        pendingChanges += 1
        busy = true
        mutations.enqueue { [weak self] in
            do {
                try await api.setFolderTranscription(enabled)
                self?.failure = nil
            } catch {
                if !Task.isCancelled { self?.failure = error.localizedDescription }
            }
            await self?.refresh(api)
            self?.finishChange()
        }
    }

    func cancelPendingWork() {
        reads.cancel()
        mutations.cancelAll()
        pendingChanges = 0
        busy = false
    }

    private func finishChange() {
        pendingChanges = max(pendingChanges - 1, 0)
        busy = pendingChanges > 0
    }

    private func refresh(_ api: FolderTranscriptionManaging) async {
        do {
            let next = try await api.folderTranscriptionPlan()
            guard !Task.isCancelled else { return }
            plan = next
        } catch {
            if !Task.isCancelled { failure = error.localizedDescription }
        }
    }

    // MARK: - Copy (pure, tested)

    /// "1 h 12 min", "4 min", "under a minute"
    nonisolated static func durationText(_ seconds: Int) -> String {
        if seconds < 60 { return String(localized: "under a minute") }
        let minutes = Int((Double(seconds) / 60).rounded())
        if minutes < 60 { return String(localized: "\(minutes) min") }
        let hours = minutes / 60
        let rest = minutes % 60
        return rest == 0 ? String(localized: "\(hours) h") : String(localized: "\(hours) h \(rest) min")
    }

    /// Whether the popover offers anything: recordings exist, or transcription is on.
    nonisolated static func shows(_ plan: FolderTranscriptionPlan?) -> Bool {
        guard let plan else { return false }
        return plan.files > 0 || plan.enabled
    }

    /// "3 recordings · 1 h 12 min" (≈ when lengths came from file sizes, + when truncated)
    nonisolated static func summary(_ plan: FolderTranscriptionPlan) -> String {
        let count = plan.truncated
            ? String(localized: "\(plan.files)+ recordings")
            : String(localized: "\(plan.files) recordings")
        guard plan.durationSeconds > 0 else { return count }
        let duration = durationText(plan.durationSeconds)
        return "\(count) · " + (plan.durationExact ? duration : String(localized: "about \(duration)"))
    }

    nonisolated static func stateLine(_ plan: FolderTranscriptionPlan) -> String {
        if plan.enabled { return String(localized: "Transcribed in the background so their words are searchable.") }
        if !plan.available {
            let reason = plan.reason ?? String(localized: "unavailable")
            return String(localized: "Not searchable — this computer has no speech recognition (\(reason)).")
        }
        return String(localized: "Not searchable yet. They are only transcribed when you open one.")
    }

    /// The confirmation dialog's message: what it costs and what it touches.
    nonisolated static func confirmMessage(_ plan: FolderTranscriptionPlan) -> String {
        let duration = durationText(plan.estimatedSeconds)
        let time = plan.estimatedSeconds < 60 ? String(localized: "less than a minute") : String(localized: "about \(duration)")
        let files = summary(plan)
        return String(localized: "\(files). Transcribing takes \(time) on this computer and runs in the background; new recordings in this folder are transcribed too. Transcripts are kept in Mokun's cache — your folder is not changed. You can turn this off here at any time.")
    }
}
