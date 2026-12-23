// DesignEditStore+Flush.swift
// Edit mode and Fine-tune have no save step: every change is a draft that shows on the page at once and is
// written once the user rests (`settle`), the selection ends or changes, or the page, design or tab does. A
// flush writes every pending draft of the session in order; the runtime joins consecutive writes of one page into
// one checkpoint run, so one ⌘Z takes the whole batch back. The controls stay live while a write runs: changes
// made meanwhile are pending again and go out with the next flush.

import Foundation

extension DesignEditStore {
    /// How long a quitting app waits for the last write: one round trip to the local runtime; a write that
    /// takes longer is given up rather than blocking the quit.
    /// @provenance cap
    static let quitDeadline: Duration = .seconds(3)
    /// Every store, so the app can reach the ones that owe the page a write when it quits.
    static let live = NSHashTable<DesignEditStore>.weakObjects()

    /// Some store (edit drafts or speaker notes) still owes the page a write.
    static var anyPending: Bool {
        live.allObjects.contains { $0.hasChanges || $0.pendingWrites > 0 }
            || DeckNotesStore.live.allObjects.contains { $0.owesWrite }
    }

    /// Writes what every store owes; returns when it is written or `deadline` has passed, whichever is first.
    static func flushAll(within deadline: Duration = quitDeadline) async {
        let (finished, signal) = AsyncStream<Void>.makeStream()
        Task { @MainActor in
            for store in live.allObjects { await store.flush() }
            for store in DeckNotesStore.live.allObjects { await store.flushAndWait() }
            signal.yield()
        }
        let timeout = Task {
            try? await Task.sleep(for: deadline)
            signal.yield()
        }
        for await _ in finished { break }
        timeout.cancel()
    }

    /// The writes the drafts still owe the page, in order: the element's style, its text, the tokens, the declared controls.
    func pendingChanges() -> [DesignEditRequest] {
        var changes: [DesignEditRequest] = []
        if let target {
            let style = draftStyle.filter { $0.value != (written.style[$0.key] ?? target.style[$0.key] ?? "") }
            changes.append(contentsOf: target.styleEdits(style))
            if let text = target.text {
                let current = written.text ?? text
                if draftText != current {
                    changes.append(.text(from: current, to: draftText, selector: target.anchor.selector))
                }
            }
            if let runs = target.runs, let draft = draftRuns {
                let current = written.runs ?? runs
                if draft != current {
                    changes.append(.textRuns(selector: target.anchor.selector, from: current, to: draft))
                }
            }
        }
        let changedTokens = draftTokens.filter { name, value in
            value != (written.tokens[name] ?? tokens.first { $0.name == name }?.value)
        }
        if !changedTokens.isEmpty { changes.append(.tokens(changedTokens)) }
        for tweak in tweaks {
            if let value = tweakDrafts.values[tweak.id], value != written.tweaks[tweak.id] {
                changes.append(.tweak(id: tweak.id, value: value))
            }
        }
        return changes
    }

    var hasChanges: Bool { !pendingChanges().isEmpty }

    /// A draft changed: the write follows once the user rests.
    func noteChanged() {
        idleTask?.cancel()
        guard hasChanges else {
            idleTask = nil
            return
        }
        let delay = settle
        idleTask = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled else { return }
            await self?.flush()
        }
    }

    /// Writes every pending draft and waits until the writer is idle.
    func flush() async {
        idleTask?.cancel()
        idleTask = nil
        if let batch = takeBatch() { enqueue(batch) }
        await writeChain?.value
    }

    /// Runs `action` once the changes are written; with nothing to write it runs now.
    func flushThen(_ action: @escaping () -> Void) {
        guard hasChanges || pendingWrites > 0 else {
            action()
            return
        }
        Task { [weak self] in
            await self?.flush()
            action()
        }
    }

    /// Hands the session's pending drafts to the writer without waiting; the live preview stays until the write is done.
    func retire() {
        guard mode != .off, let batch = takeBatch() else { return }
        if let sheet = draftSheet() { retiredSheets[batch.id] = sheet }
        enqueue(batch)
    }

    /// The pending drafts as one batch, counted as written from now on: later changes are compared against them.
    private func takeBatch() -> WriteBatch? {
        guard let page else { return nil }
        let changes = pendingChanges()
        guard !changes.isEmpty else { return nil }
        let batch = WriteBatch(
            id: nextBatchId(), session: session, page: page, changes: changes, before: written,
            baseline: [baseline, latestWritten[page]].compactMap { $0 }.max()
        )
        markWritten()
        return batch
    }

    private func nextBatchId() -> Int {
        batchCount += 1
        return batchCount
    }

    private func markWritten() {
        if let target {
            written.style.merge(draftStyle) { _, draft in draft }
            if target.text != nil { written.text = draftText }
            if target.runs != nil { written.runs = draftRuns }
        }
        written.tokens.merge(draftTokens) { _, draft in draft }
        written.tweaks.merge(tweakDrafts.values) { _, draft in draft }
    }

    private func enqueue(_ batch: WriteBatch) {
        let previous = writeChain
        pendingWrites += 1
        writeChain = Task { [weak self] in
            await previous?.value
            await self?.perform(batch)
        }
    }

    private func perform(_ batch: WriteBatch) async {
        defer {
            pendingWrites -= 1
            if retiredSheets.removeValue(forKey: batch.id) != nil { showPreviewStyles() }
        }
        guard let client else { return }
        let timing = moments?.begin(
            .editPainted, sessionId: batch.page.sessionId, scope: batch.page.ref,
            variant: DesignEditRequest.momentVariant(batch.changes)
        )
        do {
            for change in batch.changes {
                let answer = try await client.editDesignPage(
                    ref: batch.page.ref, edit: change, preview: false,
                    expectedModifiedAtMs: [batch.baseline, latestWritten[batch.page]].compactMap { $0 }.max(),
                    sessionId: batch.page.sessionId
                )
                if let stamp = answer.modifiedAtMs { noteBaseline(stamp, for: batch.page) }
            }
            // The page changed under the user while the write ran: it was made, nothing here still applies.
            if page != batch.page { timing?.drop() }
        } catch {
            if page != batch.page {
                timing?.drop()
            } else {
                timing?.failed()
            }
            if batch.session == session { written = batch.before }
            setErrorFromWrite(Self.saveMessage(error))
        }
    }

    /// The stale refusal says what to do next; every other failure is the runtime's own words.
    static func saveMessage(_ error: Error) -> String {
        if (error as? DesignFailure)?.isStale == true {
            return String(localized: "The page changed in the meantime. Start this change again from the current page.")
        }
        return DesignFailure.text(error)
    }
}
