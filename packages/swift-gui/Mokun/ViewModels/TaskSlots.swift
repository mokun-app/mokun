// TaskSlots.swift
// The two shapes of a ViewModel's async work. `LatestTaskSlot`: the newest
// request wins and a superseded one can neither write its result nor clear the
// busy flag the newer one owns. `SerialTaskQueue`: mutations that must each run
// to the end, one after another; a later one never cancels an earlier one.

import Foundation

/// Latest wins: `start` cancels the running task; `isCurrent` and `finally` are false/skipped for a superseded one.
@MainActor
final class LatestTaskSlot {
    private var task: Task<Void, Never>?
    private var generation = 0

    var isRunning: Bool { task != nil }

    /// `work` gets `isCurrent` to check after each await before it writes state; `finally` (busy flags) runs only while the task is still the newest.
    func start(
        _ work: @escaping @MainActor (_ isCurrent: @MainActor () -> Bool) async -> Void,
        finally: (@MainActor () -> Void)? = nil
    ) {
        task?.cancel()
        generation += 1
        let mine = generation
        task = Task { [weak self] in
            await work { [weak self] in self?.generation == mine }
            guard let self, generation == mine else { return }
            task = nil
            finally?()
        }
    }

    func cancel() {
        generation += 1
        task?.cancel()
        task = nil
    }

    func waitUntilIdle() async {
        await task?.value
    }
}

/// Runs enqueued work one at a time in order; `cancelAll` is for teardown only.
@MainActor
final class SerialTaskQueue {
    private var tasks: [Int: Task<Void, Never>] = [:]
    private var tail: Task<Void, Never>?
    private var nextId = 0

    func enqueue(_ work: @escaping @MainActor () async -> Void) {
        let previous = tail
        let id = nextId
        nextId += 1
        let task = Task { [weak self] in
            await previous?.value
            if !Task.isCancelled { await work() }
            self?.tasks[id] = nil
        }
        tasks[id] = task
        tail = task
    }

    func cancelAll() {
        for task in tasks.values { task.cancel() }
        tasks = [:]
        tail = nil
    }

    func waitUntilIdle() async {
        await tail?.value
    }
}
