// DesignPageHistory.swift
// One undo / redo per design page, whoever changed it last: ⌘Z and ⇧⌘Z in the Design preview and in
// the chat Canvas step the page's history in the session — the user's edits and
// the model's runs alike. The runtime keeps the history and writes the earlier
// state back (`designPageHistory`, `undoDesignPage`, `redoDesignPage`); this
// holds what the menus and the shortcut need (what the next step takes back,
// why it waits) and tells the owner when the page was written, so the preview
// loads it. The Design tab and the Canvas each own one store. Mirrors Tauri
// `app/use-design-history.ts`.

import Foundation
import Observation

/// Undo takes the newest change back; redo brings the one undone last.
enum DesignHistoryStep: String, CaseIterable {
    case undo, redo

    var wireMethod: String { self == .undo ? "undoDesignPage" : "redoDesignPage" }

    var title: String {
        self == .undo ? String(localized: "Undo") : String(localized: "Redo")
    }

    var systemImage: String {
        self == .undo ? "arrow.uturn.backward" : "arrow.uturn.forward"
    }
}

/// One change of a page in its history (`DesignPageChange` of the runtime).
struct DesignPageChange: Equatable, Identifiable {
    let id: String
    /// `user` (Edit, Tweaks, a restore) or `model` (a run, a quick edit).
    let source: String
    /// `run`, `edit`, `tweak`, `restore` or `copy` (the start of a copied page, never a step).
    let kind: String
    /// Empty for `copy`: worded from `lineage`.
    let label: String
    /// Epoch milliseconds.
    let startedAt: Double
    /// `copy` only: where the page was copied from and at which version.
    var lineage: ArtifactLineage? = nil

    static func decode(_ value: Any?) -> DesignPageChange? {
        guard let record = value as? [String: Any],
              let id = record["id"] as? String, !id.isEmpty,
              let label = record["label"] as? String else { return nil }
        return DesignPageChange(
            id: id,
            source: record["source"] as? String ?? "model",
            kind: record["kind"] as? String ?? "run",
            label: label,
            startedAt: (record["startedAt"] as? NSNumber)?.doubleValue ?? 0,
            lineage: ArtifactLineage(wire: record["lineage"])
        )
    }
}

/// `designPageHistory`: what undo and redo would take, newest first.
struct DesignPageHistory: Equatable {
    var changes: [DesignPageChange] = []
    var redo: [DesignPageChange] = []
    /// A copied page: its history starts with the copy (`start`); never a step, so not in `changes`.
    var start: DesignPageChange?
    /// The chat is running: a step answers `page_busy`.
    var busy = false
    /// False once something else wrote the page since its newest change: a step answers `stale`.
    var intact = true

    static func decode(_ raw: Any?) -> DesignPageHistory {
        let record = raw as? [String: Any] ?? [:]
        func list(_ key: String) -> [DesignPageChange] {
            (record[key] as? [Any] ?? []).compactMap(DesignPageChange.decode)
        }
        return DesignPageHistory(
            changes: list("changes"), redo: list("redo"), start: DesignPageChange.decode(record["start"]),
            busy: record["busy"] as? Bool ?? false, intact: record["intact"] as? Bool ?? true
        )
    }
}

/// An `undoDesignPage` / `redoDesignPage` answer.
struct DesignPageStepAnswer: Equatable {
    /// The change taken back (undo) or brought back (redo).
    var change: DesignPageChange?
    /// The page's write time after the step: the next change's baseline.
    var modifiedAtMs: Double?

    static func decode(_ result: [String: Any]) -> DesignPageStepAnswer {
        DesignPageStepAnswer(
            change: DesignPageChange.decode(result["change"]),
            modifiedAtMs: (result["modifiedAtMs"] as? NSNumber)?.doubleValue
        )
    }
}

/// One element that differs between a copied page and its source (`previewTakeOver`).
struct TakeOverChange: Equatable, Identifiable {
    /// `theirs`: only the source changed it (taken); `ours`: only the copy did (kept); `both`: a conflict.
    enum Side: String { case theirs, ours, both }
    enum Action: String { case changed, added, removed, reordered }

    /// Opaque; the key of `takeOver`'s `resolutions`.
    let id: String
    let side: Side
    let action: Action
    /// The element's tag; `style` for a rule of the page's design edits (`text` is its selector).
    let tag: String
    let text: String?

    /// A side or action a newer runtime adds reads as a conflict the user looks at, never as taken.
    static func decode(_ value: Any?) -> TakeOverChange? {
        guard let record = value as? [String: Any], let id = record["id"] as? String, !id.isEmpty else { return nil }
        let text = record["text"] as? String
        return TakeOverChange(
            id: id,
            side: Side(rawValue: record["side"] as? String ?? "") ?? .both,
            action: Action(rawValue: record["action"] as? String ?? "") ?? .changed,
            tag: record["tag"] as? String ?? "",
            text: text?.isEmpty == false ? text : nil
        )
    }
}

/// `previewTakeOver`: what taking the source's newer version over would do. Nothing is written.
struct TakeOverPreview: Equatable {
    var changes: [TakeOverChange] = []
    /// Exact even when `changes` is cut (`truncated`).
    var theirs = 0
    var ours = 0
    var both = 0
    var truncated = false
    /// The copy kept no base: every difference is a conflict.
    var twoWay = false
    /// The copy and its source are the same page.
    var upToDate = false
    /// The page's write time: `expectedModifiedAtMs` of `takeOver`.
    var modifiedAtMs: Double?

    var hasConflicts: Bool { both > 0 }

    /// Nil when the runtime refused the preview (the page is no copy, its source is gone).
    static func decode(_ result: [String: Any]) -> TakeOverPreview? {
        guard result["success"] as? Bool == true else { return nil }
        let changes = (result["changes"] as? [Any] ?? []).compactMap(TakeOverChange.decode)
        let counts = result["counts"] as? [String: Any] ?? [:]
        func count(_ key: String, _ side: TakeOverChange.Side) -> Int {
            (counts[key] as? NSNumber)?.intValue ?? changes.filter { $0.side == side }.count
        }
        return TakeOverPreview(
            changes: changes,
            theirs: count("theirs", .theirs), ours: count("ours", .ours), both: count("both", .both),
            truncated: result["truncated"] as? Bool ?? false,
            twoWay: result["twoWay"] as? Bool ?? false,
            upToDate: result["upToDate"] as? Bool ?? false,
            modifiedAtMs: (result["modifiedAtMs"] as? NSNumber)?.doubleValue
        )
    }
}

/// A `takeOver` answer that landed.
struct TakeOverAnswer: Equatable {
    /// False when the page needed no change (only the copy's base moved).
    var written = true
    var modifiedAtMs: Double?
    /// `both`: the source page as it was written next to the page.
    var variantRef: String?

    static func decode(_ result: [String: Any]) -> TakeOverAnswer? {
        guard result["success"] as? Bool == true else { return nil }
        let variant = result["variantRef"] as? String
        return TakeOverAnswer(
            written: result["written"] as? Bool ?? true,
            modifiedAtMs: (result["modifiedAtMs"] as? NSNumber)?.doubleValue,
            variantRef: variant?.isEmpty == false ? variant : nil
        )
    }
}

@MainActor
@Observable
final class DesignPageHistoryStore {
    private(set) var history = DesignPageHistory()
    /// The history of the page was read at least once (until then it is unknown, not empty).
    private(set) var hasLoaded = false
    /// A step is under way: a second one waits for it.
    private(set) var isStepping = false
    private(set) var error: String?
    /// The page the history belongs to.
    private(set) var page: DesignActionTarget?

    @ObservationIgnored weak var client: (any DesignRefineClient)?
    /// The step wrote the page: the owner loads it again and tells the user.
    @ObservationIgnored var onStepped: ((DesignHistoryStep, DesignPageStepAnswer) -> Void)?
    /// Why the owner's page waits for reasons of its own (an earlier version on screen, a draft being written).
    @ObservationIgnored var externalLock: () -> String? = { nil }
    /// Times a step until the preview shows the written page (`history_painted`); nil: not timed.
    @ObservationIgnored weak var moments: DesignMomentClock?
    @ObservationIgnored private var modifiedAt: Double?
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private let reloadSlot = LatestTaskSlot()

    /// "Copied from …": how a copied page's history starts; nil for a page that is no copy.
    var copiedFrom: String? {
        history.start?.lineage.map { ArtifactProvenance.text(for: $0.source, copied: true) }
    }

    var nextUndo: DesignPageChange? { history.changes.first }
    var nextRedo: DesignPageChange? { history.redo.first }

    func next(_ step: DesignHistoryStep) -> DesignPageChange? {
        step == .undo ? nextUndo : nextRedo
    }

    /// Why a step waits (a disabled row's reason); nil when it can run.
    func lock(_ step: DesignHistoryStep) -> String? {
        if let external = externalLock() { return external }
        guard page != nil, hasLoaded, next(step) != nil else {
            return step == .undo ? String(localized: "Nothing to undo") : String(localized: "Nothing to redo")
        }
        if history.busy { return DesignActionGate.reason(viewingEarlier: false, running: true) }
        if !history.intact {
            return String(localized: "This page was changed outside its history — use History to go further back")
        }
        return nil
    }

    func canStep(_ step: DesignHistoryStep) -> Bool {
        !isStepping && lock(step) == nil
    }

    /// What the step does, for a row's help: the change it takes back or brings back.
    func detail(_ step: DesignHistoryStep) -> String? {
        guard let change = next(step) else { return nil }
        return step == .undo
            ? String(localized: "Takes back: \(change.label)")
            : String(localized: "Brings back: \(change.label)")
    }

    // MARK: Page

    /// The page the history belongs to; it changes with the page and with each write of it.
    func setTarget(sessionId: String?, ref: String?, modifiedAt: Double?) {
        let next = sessionId.flatMap { sid in ref.map { DesignActionTarget(sessionId: sid, ref: $0) } }
        guard next != page || modifiedAt != self.modifiedAt else { return }
        let samePage = next == page
        page = next
        self.modifiedAt = modifiedAt
        error = nil
        if !samePage {
            history = DesignPageHistory()
            hasLoaded = false
            generation += 1
        }
        reload()
    }

    /// Reads the history again without waiting for it (a write, a reload, the chat starting or stopping).
    func reload() {
        guard page != nil, client != nil else { return }
        reloadSlot.start { [weak self] _ in await self?.load() }
    }

    func cancelPendingWork() {
        reloadSlot.cancel()
    }

    func load() async {
        guard let started = page, let client else { return }
        generation += 1
        let mine = generation
        do {
            let read = try await client.designPageHistory(ref: started.ref, sessionId: started.sessionId)
            guard mine == generation, started == page else { return }
            history = read
            hasLoaded = true
        } catch {
            guard mine == generation, started == page else { return }
            // A history that cannot be read leaves the steps unavailable; reading it is not the user's to fix.
            history = DesignPageHistory()
            hasLoaded = true
        }
    }

    // MARK: Steps

    /// Takes the newest change back, or brings the one undone last. A refusal (`page_busy`, `stale`,
    /// …) is the runtime's own words; the history is read again either way. `expecting` names the change the
    /// caller means to take back (a "Changed by Mokun" tag's run): another change on top refuses it as stale.
    func perform(_ step: DesignHistoryStep, expecting change: String? = nil) async {
        guard canStep(step), let started = page, let client, let expected = change ?? next(step)?.id else { return }
        isStepping = true
        error = nil
        defer { isStepping = false }
        // The step is on screen once the owner has loaded the page again (`onStepped`).
        let timing = moments?.begin(.historyPainted, sessionId: started.sessionId, scope: started.ref, variant: step.rawValue)
        do {
            let answer = try await client.stepDesignPage(step, ref: started.ref, expectedId: expected, sessionId: started.sessionId)
            guard started == page else {
                timing?.drop()
                return
            }
            onStepped?(step, answer)
        } catch {
            if started == page {
                self.error = DesignFailure.text(error)
                timing?.failed()
            } else {
                timing?.drop()
            }
        }
        await load()
    }

    func clearError() {
        error = nil
    }
}
