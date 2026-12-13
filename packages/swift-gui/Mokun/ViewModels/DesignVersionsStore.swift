// DesignVersionsStore.swift
// History of the previewed design page: its earlier versions — the state before each run that changed it —
// shown in the preview under a banner ("Viewing an earlier version · Restore ·
// Back to current"), or restored as a change of its own, so it can be undone.
// The runtime keeps the versions (`listDesignPageVersions`,
// `restoreDesignPageVersion`) and serves one at the page's own URL
// (`?view=design&version=<runId>`, so its assets resolve); this holds which
// one the preview shows (`DesignShellWiring` turns it into the preview's target).
// Mirrors Tauri `app/use-design-versions.ts`.

import Foundation
import Observation

/// An earlier version of a design page (`listDesignPageVersions`): its state
/// before a run changed it.
struct DesignPageVersion: Equatable, Identifiable {
    let runId: String
    let label: String
    /// Epoch milliseconds the run started.
    let startedAt: Double
    /// The file as it was; nil when that run created the page.
    let snapshotPath: String?
    /// Who made the change (`user` or `mokun`) and what it was (`edit`, `tweak`, `restore`, `run`, `copy`); nil from a runtime that does not say.
    var by: String? = nil
    var kind: String? = nil

    var id: String { runId }

    /// The row's lead: who and what — "Mokun · the sentence", "You · Edit" — and, where the runtime says neither,
    /// the run it stands before.
    var title: String {
        switch by {
        case "mokun": return String(localized: "Mokun · \(label)")
        case "user": return String(localized: "You · \(Self.what(kind: kind, label: label))")
        default: return String(localized: "Before: \(label)")
        }
    }

    /// What the user's own change was, worded from its kind; a kind this client does not know keeps the runtime's label.
    static func what(kind: String?, label: String) -> String {
        switch kind {
        case "edit": return String(localized: "designVersion.kind.edit", defaultValue: "Edit", comment: "History row: a change the user made by editing an element")
        case "tweak": return MokunAction.designControls.text()
        case "restore": return String(localized: "Restored a version")
        case "copy": return String(localized: "designVersion.kind.copy", defaultValue: "Copy", comment: "History row: the page started as a copy of another")
        default: return label
        }
    }

    static func decodeList(_ value: Any?) -> [DesignPageVersion] {
        ((value as? [String: Any])?["versions"] as? [[String: Any]] ?? []).compactMap { entry in
            guard let runId = entry["runId"] as? String, let label = entry["label"] as? String else { return nil }
            return DesignPageVersion(
                runId: runId,
                label: label,
                startedAt: (entry["startedAt"] as? NSNumber)?.doubleValue ?? 0,
                snapshotPath: entry["snapshotPath"] as? String,
                by: entry["by"] as? String,
                kind: entry["kind"] as? String
            )
        }
    }
}

@MainActor
@Observable
final class DesignVersionsStore {
    private(set) var versions: [DesignPageVersion] = []
    /// The version the preview shows instead of the current page (the History banner).
    private(set) var shown: DesignPageVersion? {
        didSet { if oldValue?.runId != shown?.runId { onShownChange?() } }
    }
    private(set) var isLoading = false
    /// The list of the previewed page was read at least once (until then it is unknown, not empty).
    private(set) var hasLoaded = false
    private(set) var isRestoring = false
    private(set) var error: String?
    /// The previewed page; it changes with the page and with each write of it.
    private(set) var page: DesignPreviewPage?

    @ObservationIgnored weak var client: (any DesignTabClient)?
    /// The shown version changed (to an earlier one, or back to the current file).
    @ObservationIgnored var onShownChange: (() -> Void)?
    @ObservationIgnored private var loadGeneration = 0

    var shownRunId: String? { shown?.runId }
    /// The preview shows an earlier version: editing, comments and actions wait
    /// until the user is back on the current page (they act on the current file).
    var isViewingEarlier: Bool { shown != nil }

    private var target: DesignActionTarget? {
        page.map { DesignActionTarget(sessionId: $0.sessionId, ref: $0.ref) }
    }

    /// The previewed page. A new page — or a new write of the same page, which
    /// the preview loads — ends viewing an earlier version.
    func setPage(_ next: DesignPreviewPage?) {
        guard next?.id != page?.id || next?.modifiedAt != page?.modifiedAt else { return }
        let samePage = next?.id == page?.id
        page = next
        shown = nil
        error = nil
        if !samePage {
            versions = []
            hasLoaded = false
            isLoading = false
            loadGeneration += 1
        }
    }

    /// Reads the page's versions (the History panel opens, the page changes or is written).
    func load() async {
        guard let page, let client, let started = target else { return }
        loadGeneration += 1
        let generation = loadGeneration
        isLoading = true
        error = nil
        defer { if generation == loadGeneration { isLoading = false } }
        do {
            let read = try await client.designPageVersions(ref: page.ref, sessionId: page.sessionId)
            guard generation == loadGeneration, started.samePage(as: target) else { return }
            versions = read
            hasLoaded = true
        } catch {
            guard generation == loadGeneration, started.samePage(as: target) else { return }
            self.error = DesignFailure.text(error)
            hasLoaded = true
        }
    }

    /// A version a run created the page in has no earlier file to show.
    func show(_ version: DesignPageVersion) {
        guard version.snapshotPath != nil else { return }
        shown = version
    }

    /// The page as it was before the run `runId` (a "Changed by Mokun" tag's "View before"); the listing is
    /// read again when it does not hold the run yet.
    func show(runId: String) async {
        if !versions.contains(where: { $0.runId == runId }) { await load() }
        if let version = versions.first(where: { $0.runId == runId }) { show(version) }
    }

    func showCurrent() {
        shown = nil
    }

    /// Writes the version back; the new write brings the preview to the current page.
    @discardableResult
    func restore(_ version: DesignPageVersion) async -> Bool {
        guard let page, let client, let started = target, !isRestoring else { return false }
        isRestoring = true
        error = nil
        defer { isRestoring = false }
        do {
            try await client.restoreDesignPageVersion(ref: page.ref, runId: version.runId, sessionId: page.sessionId)
            if started.samePage(as: target) { showCurrent() }
            return true
        } catch {
            if started.samePage(as: target) { self.error = DesignFailure.text(error) }
            return false
        }
    }
}
