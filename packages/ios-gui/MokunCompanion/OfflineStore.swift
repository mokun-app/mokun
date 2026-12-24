import Foundation

/// Durable on-device store behind the offline cache: one directory per paired Mac, files written
/// atomically under Data Protection `completeUntilFirstUserAuthentication`, the directory excluded
/// from backups, and a byte budget that drops the least recently used file first. Pure file I/O
/// with no globals, so a test points it at a temporary folder.
struct OfflineStore: Sendable {
    /// Everything the phone keeps for offline reading, in bytes; the least recently used files go first.
    /// @provenance design
    static let defaultBudget = 150 * 1_048_576

    /// Files that are state, not cache: eviction never removes them.
    static let pinnedNames: Set<String> = ["outbox.json", "meta.json"]

    let root: URL
    let budget: Int

    init(root: URL, budget: Int = OfflineStore.defaultBudget) {
        self.root = root
        self.budget = budget
    }

    // MARK: Files

    func prepare() {
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        var url = root
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
    }

    /// Writes `data` at `path` (relative to the root), then trims the store to its budget.
    func write(_ data: Data, to path: String) {
        let url = root.appendingPathComponent(path)
        try? FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        // The creation date keeps when the content came from the Mac; reading moves only the modification date.
        try? FileManager.default.setAttributes([.creationDate: Date()], ofItemAtPath: url.path)
        evict()
    }

    /// When the file's content was written, however often it was read since.
    func writtenAt(_ path: String) -> Date? {
        let url = root.appendingPathComponent(path)
        return (try? FileManager.default.attributesOfItem(atPath: url.path))?[.creationDate] as? Date
    }

    /// The file's bytes; reading counts as use, so a chat the person keeps opening outlives older ones.
    func read(_ path: String) -> Data? {
        let url = root.appendingPathComponent(path)
        guard let data = try? Data(contentsOf: url) else { return nil }
        try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: url.path)
        return data
    }

    func remove(_ path: String) {
        try? FileManager.default.removeItem(at: root.appendingPathComponent(path))
    }

    func exists(_ path: String) -> Bool {
        FileManager.default.fileExists(atPath: root.appendingPathComponent(path).path)
    }

    /// Forgets everything of this Mac.
    func purge() {
        try? FileManager.default.removeItem(at: root)
    }

    /// The names of the files and folders directly under `folder`; empty when there is none.
    func names(in folder: String) -> [String] {
        (try? FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent(folder).path)) ?? []
    }

    // MARK: Budget

    struct Entry: Equatable {
        let path: String
        let bytes: Int
        let modified: Date
    }

    func entries() -> [Entry] {
        let keys: [URLResourceKey] = [.fileSizeKey, .contentModificationDateKey, .isRegularFileKey]
        guard let walker = FileManager.default.enumerator(
            at: root, includingPropertiesForKeys: keys) else { return [] }
        let prefix = root.standardizedFileURL.path + "/"
        return walker.compactMap { item in
            guard let url = item as? URL, let values = try? url.resourceValues(forKeys: Set(keys)),
                  values.isRegularFile == true else { return nil }
            let full = url.standardizedFileURL.path
            guard full.hasPrefix(prefix) else { return nil }
            return Entry(
                path: String(full.dropFirst(prefix.count)), bytes: values.fileSize ?? 0,
                modified: values.contentModificationDate ?? .distantPast)
        }
    }

    func totalBytes() -> Int { entries().reduce(0) { $0 + $1.bytes } }

    /// The paths to delete so the cache fits `budget`: oldest use first, state files never.
    static func victims(_ entries: [Entry], budget: Int) -> [String] {
        var total = entries.reduce(0) { $0 + $1.bytes }
        guard total > budget else { return [] }
        var doomed: [String] = []
        let candidates = entries
            .filter { !pinnedNames.contains(($0.path as NSString).lastPathComponent) }
            .sorted { $0.modified < $1.modified }
        for entry in candidates where total > budget {
            doomed.append(entry.path)
            total -= entry.bytes
        }
        return doomed
    }

    func evict() {
        for path in Self.victims(entries(), budget: budget) { remove(path) }
    }
}
