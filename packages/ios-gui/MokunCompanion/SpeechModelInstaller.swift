import CryptoKit
import Foundation

/// Files of the speech model store: installs one engine atomically (download into a staging folder,
/// verify, then swap folders), reads what is installed and removes it. No UI state; the store drives it.
struct SpeechModelInstaller: Sendable {
    /// `.../Application Support/SpeechModels`.
    let root: URL

    enum Failure: Error, Equatable {
        case digestMismatch(String)
        case notEnoughSpace(needed: Int64)
    }

    static let recordName = ".installed.json"
    private static let stagingName = ".staging"
    private static let trashName = ".trash"
    private static let partSuffix = ".part"

    func folder(of engine: SpeechEngine) -> URL { root.appendingPathComponent(engine.rawValue, isDirectory: true) }
    private func staging(of engine: SpeechEngine) -> URL {
        root.appendingPathComponent(Self.stagingName, isDirectory: true).appendingPathComponent(engine.rawValue, isDirectory: true)
    }

    // MARK: - Reading

    /// What the engine folder claims to hold, when every file is there at its size; nil otherwise.
    func installed(_ engine: SpeechEngine) -> SpeechInstalledRecord? {
        let folder = folder(of: engine)
        guard let data = try? Data(contentsOf: folder.appendingPathComponent(Self.recordName)),
              let record = try? JSONDecoder().decode(SpeechInstalledRecord.self, from: data),
              SpeechEngineFiles.isComplete(engine, names: Set(record.files.map(\.name))) else { return nil }
        let intact = record.files.allSatisfy { file in
            guard let url = SpeechModelPath.url(of: file.name, in: folder),
                  let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size]) as? NSNumber
            else { return false }
            return size.int64Value == file.size
        }
        return intact ? record : nil
    }

    /// Bytes the store holds on disk (every engine, staging included).
    func diskBytes() -> Int64 {
        guard let walker = FileManager.default.enumerator(
            at: root, includingPropertiesForKeys: [.fileSizeKey, .isRegularFileKey]) else { return 0 }
        var total: Int64 = 0
        for case let url as URL in walker {
            guard let values = try? url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey]),
                  values.isRegularFile == true else { continue }
            total += Int64(values.fileSize ?? 0)
        }
        return total
    }

    // MARK: - Installing

    /// Brings the engine folder to `plan`: reuses unchanged files, downloads the rest, verifies every
    /// download against its digest and swaps the finished folder in. `progress` gets the bytes of
    /// `plan.toDownload` done so far.
    @concurrent
    func install(
        _ plan: SpeechModelPlan, using transport: any SpeechModelTransport,
        progress: @escaping @Sendable (Int64) -> Void
    ) async throws {
        let fm = FileManager.default
        try Self.requireSpace(for: plan.downloadBytes, at: root)
        let staging = staging(of: plan.engine)
        try prepareStaging(staging, version: plan.version)
        let live = folder(of: plan.engine)
        var done: Int64 = 0
        for file in plan.files {
            try Task.checkCancellation()
            guard let target = SpeechModelPath.url(of: file.name, in: staging) else {
                throw SpeechModelPlan.Failure.unsafeFileName(file.name)
            }
            try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            if Self.hasSize(target, file.size) {
                if plan.toDownload.contains(file) { done += file.size; progress(done) }
                continue
            }
            if plan.reusable.contains(file), let source = SpeechModelPath.url(of: file.name, in: live),
               Self.hasSize(source, file.size) {
                try? fm.removeItem(at: target)
                try fm.copyItem(at: source, to: target)
                continue
            }
            let base = done
            try await fetch(file, of: plan.engine, to: target, transport: transport) { progress(base + $0) }
            done += file.size
            progress(done)
        }
        let record = SpeechInstalledRecord(version: plan.version, files: plan.files)
        try JSONEncoder().encode(record).write(to: staging.appendingPathComponent(Self.recordName))
        try swapIn(plan.engine)
    }

    /// One file: resume a `.part`, verify, and only then give it its name. A digest mismatch of a resumed
    /// file restarts it from zero once (the partial may be corrupt); a mismatch of a fresh download is the
    /// Mac's file.
    private func fetch(
        _ file: SpeechModelFile, of engine: SpeechEngine, to target: URL,
        transport: any SpeechModelTransport, progress: @escaping @Sendable (Int64) -> Void
    ) async throws {
        let fm = FileManager.default
        let part = URL(fileURLWithPath: target.path + Self.partSuffix)
        var restarted = false
        while true {
            let have = (try? fm.attributesOfItem(atPath: part.path)[.size] as? NSNumber)?.int64Value
            let offset = have.map { $0 <= file.size ? $0 : 0 } ?? 0
            if have != nil, offset == 0 { try? fm.removeItem(at: part) }
            if offset < file.size || !fm.fileExists(atPath: part.path) {
                try await transport.download(file, of: engine, into: part, resumingAt: offset, progress: progress)
            }
            if try Self.sha256(of: part) == file.sha256.lowercased() {
                try? fm.removeItem(at: target)
                try fm.moveItem(at: part, to: target)
                return
            }
            try? fm.removeItem(at: part)
            if restarted || offset == 0 { throw Failure.digestMismatch(file.name) }
            restarted = true
        }
    }

    /// A staging folder of another version holds files of other bytes: it starts clean.
    private func prepareStaging(_ staging: URL, version: String) throws {
        let fm = FileManager.default
        let marker = staging.appendingPathComponent(".version")
        if (try? String(contentsOf: marker, encoding: .utf8)) != version { try? fm.removeItem(at: staging) }
        try fm.createDirectory(at: staging, withIntermediateDirectories: true)
        try version.write(to: marker, atomically: true, encoding: .utf8)
    }

    /// The finished staging folder replaces the live one; the old version goes through a trash folder so a
    /// failed move puts it back.
    private func swapIn(_ engine: SpeechEngine) throws {
        let fm = FileManager.default
        let live = folder(of: engine)
        let trash = root.appendingPathComponent(Self.trashName, isDirectory: true)
            .appendingPathComponent("\(engine.rawValue)-\(UUID().uuidString)", isDirectory: true)
        try? fm.removeItem(at: staging(of: engine).appendingPathComponent(".version"))
        let hadLive = fm.fileExists(atPath: live.path)
        if hadLive {
            try fm.createDirectory(at: trash.deletingLastPathComponent(), withIntermediateDirectories: true)
            try fm.moveItem(at: live, to: trash)
        }
        do {
            try fm.moveItem(at: staging(of: engine), to: live)
        } catch {
            if hadLive { try? fm.moveItem(at: trash, to: live) }
            throw error
        }
        try? fm.removeItem(at: root.appendingPathComponent(Self.trashName, isDirectory: true))
    }

    // MARK: - Removing

    func remove(_ engine: SpeechEngine) {
        try? FileManager.default.removeItem(at: folder(of: engine))
        try? FileManager.default.removeItem(at: staging(of: engine))
    }

    func removeAll() {
        for engine in SpeechEngine.allCases { remove(engine) }
        try? FileManager.default.removeItem(at: root.appendingPathComponent(Self.stagingName, isDirectory: true))
        try? FileManager.default.removeItem(at: root.appendingPathComponent(Self.trashName, isDirectory: true))
    }

    // MARK: - Helpers

    private static func hasSize(_ url: URL, _ size: Int64) -> Bool {
        ((try? FileManager.default.attributesOfItem(atPath: url.path)[.size]) as? NSNumber)?.int64Value == size
    }

    /// Free space the download needs, plus room for the swap.
    /// @provenance design
    private static let spaceMargin: Int64 = 64 * 1_048_576

    private static func requireSpace(for bytes: Int64, at folder: URL) throws {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        guard let free = try? folder.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
            .volumeAvailableCapacityForImportantUsage else { return }
        if free < bytes + spaceMargin { throw Failure.notEnoughSpace(needed: bytes + spaceMargin) }
    }

    /// Lowercase hex SHA-256 of a file, read in 1 MiB steps.
    static func sha256(of url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        while let block = try handle.read(upToCount: 1 << 20), !block.isEmpty { hasher.update(data: block) }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }
}
