import Foundation

/// The displayed chat's working folder as the runtime reports it: what the
/// chat may do there and which files it changed. The explorer renders both;
/// this only fetches and tells which changes are new since the last look.
@MainActor
@Observable
final class WorkingFolderStatusModel {
    private(set) var status = WorkingFolderStatus()
    private var knownPaths: Set<String>?
    private var generation = 0

    weak var reader: WorkingFolderStatusReading?

    /// Files the chat changed and that are still on disk.
    var changedCount: Int { status.presentChanges.count }

    /// Forgets the previous folder: the next status is a baseline, not news.
    func reset() {
        generation += 1
        status = WorkingFolderStatus()
        knownPaths = nil
    }

    /// Paths of `changes` that were not there at the last look. A first look has
    /// no earlier state to compare with, so nothing is new.
    static func arrivals(known: Set<String>?, in changes: [WorkingFolderChange]) -> [String] {
        guard let known else { return [] }
        return changes.map(\.path).filter { !known.contains($0) }
    }

    /// Loads the status; returns the paths that appeared since the last load.
    @discardableResult
    func refresh() async -> [String] {
        guard let reader else { return [] }
        let started = generation
        guard let loaded = try? await reader.workingFolderStatus(), started == generation else { return [] }
        let arrived = Self.arrivals(known: knownPaths, in: loaded.presentChanges)
        knownPaths = Set(loaded.presentChanges.map(\.path))
        status = loaded
        return arrived
    }
}
