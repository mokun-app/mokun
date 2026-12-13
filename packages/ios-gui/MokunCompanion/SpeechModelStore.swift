import Foundation

/// The speech models on this phone: which engines are installed, what a download would cost, the
/// download itself with progress, and removal. The files come once from the paired Mac
/// (`SpeechModelTransport`); synthesis then runs from the local folder.
@MainActor
final class SpeechModelStore: ObservableObject {
    /// A download in progress; nil while nothing downloads.
    struct Activity: Equatable {
        let engine: SpeechEngine
        let receivedBytes: Int64
        let totalBytes: Int64
        /// The Mac's file list is being read, no bytes move yet.
        var isChecking: Bool { totalBytes == 0 }
        var fraction: Double { totalBytes > 0 ? min(1, Double(receivedBytes) / Double(totalBytes)) : 0 }
    }

    /// What `ensureReady` needs from its caller before it moves bytes.
    typealias Confirm = @MainActor (_ engine: SpeechEngine, _ downloadBytes: Int64) async -> Bool

    enum Failure: Error, Equatable {
        /// The person declined the download.
        case declined
    }

    @Published private(set) var activity: Activity?
    /// Bytes the store holds on disk, staging included.
    @Published private(set) var diskBytes: Int64 = 0
    @Published private(set) var installed: Set<SpeechEngine> = []

    /// Downloads above this size ask first (a voice is 100 MB and more).
    /// @provenance design
    static let confirmationThreshold: Int64 = 20 * 1_048_576

    private let installer: SpeechModelInstaller
    /// Engines whose file list was compared with the Mac's this launch.
    private var checked: Set<SpeechEngine> = []
    private var running: [SpeechEngine: Task<URL, Error>] = [:]

    /// `Application Support/SpeechModels`, excluded from iCloud backup: the Mac holds the originals.
    static var defaultRoot: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("SpeechModels", isDirectory: true)
    }

    init(root: URL = SpeechModelStore.defaultRoot) {
        installer = SpeechModelInstaller(root: root)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var folder = root
        try? folder.setResourceValues(values)
        refresh()
    }

    /// The engine's folder when a complete install is on disk.
    func folder(of engine: SpeechEngine) -> URL? {
        installer.installed(engine) == nil ? nil : installer.folder(of: engine)
    }

    func refresh() {
        installed = Set(SpeechEngine.allCases.filter { installer.installed($0) != nil })
        diskBytes = installer.diskBytes()
    }

    /// What reaching `engine` would download now; reads the Mac's file list.
    func plan(for engine: SpeechEngine, using transport: any SpeechModelTransport) async throws -> SpeechModelPlan {
        try SpeechModelPlan.make(
            engine: engine, manifest: try await transport.manifest(), installed: installer.installed(engine))
    }

    /// The folder of `engine`, installed or brought up to date first. Single-flight per engine. An engine
    /// that is installed keeps working when the Mac cannot be asked. `confirm` is asked before a download
    /// above `confirmationThreshold`; a "no" throws `Failure.declined`.
    func ensureReady(
        _ engine: SpeechEngine, using transport: any SpeechModelTransport, confirm: @escaping Confirm
    ) async throws -> URL {
        if let running = running[engine] { return try await running.value }
        let task = Task { @MainActor [self] () -> URL in
            defer { running[engine] = nil; activity = nil; refresh() }
            let local = folder(of: engine)
            if let local, checked.contains(engine) { return local }
            activity = Activity(engine: engine, receivedBytes: 0, totalBytes: 0)
            let plan: SpeechModelPlan
            do {
                plan = try await self.plan(for: engine, using: transport)
            } catch {
                if let local { return local }
                throw error
            }
            checked.insert(engine)
            if plan.isUpToDate, let local { return local }
            if plan.downloadBytes >= Self.confirmationThreshold {
                activity = nil
                guard await confirm(engine, plan.downloadBytes) else { throw Failure.declined }
            }
            try await download(plan, using: transport)
            return installer.folder(of: engine)
        }
        running[engine] = task
        return try await task.value
    }

    private func download(_ plan: SpeechModelPlan, using transport: any SpeechModelTransport) async throws {
        let engine = plan.engine
        let total = plan.downloadBytes
        activity = Activity(engine: engine, receivedBytes: 0, totalBytes: max(total, 1))
        let updates = ProgressRelay { [weak self] received in
            Task { @MainActor in self?.activity = Activity(engine: engine, receivedBytes: received, totalBytes: max(total, 1)) }
        }
        try await installer.install(plan, using: transport) { updates.report($0) }
    }

    /// Deletes every downloaded voice.
    func removeAll() {
        running.values.forEach { $0.cancel() }
        installer.removeAll()
        checked.removeAll()
        refresh()
    }
}

/// Throttles byte counts from a download thread to the main actor: one update per 256 KiB.
private final class ProgressRelay: @unchecked Sendable {
    private let lock = NSLock()
    private var last: Int64 = -1
    private let deliver: @Sendable (Int64) -> Void

    init(_ deliver: @escaping @Sendable (Int64) -> Void) { self.deliver = deliver }

    func report(_ received: Int64) {
        lock.lock()
        let step = received >> 18
        let isNew = step != last
        last = step
        lock.unlock()
        if isNew { deliver(received) }
    }
}
