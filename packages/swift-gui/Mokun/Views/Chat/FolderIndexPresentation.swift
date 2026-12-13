import MokunGUIKit
import Foundation

/// Copy and shape for the working-folder index UI. Pure: renders only the runtime's `folderIndexProgress` scalar —
/// no client-side timing, counting or re-derived state. Plain language
/// ("reading scans", not "OCR"); an ETA appears only once the runtime measured one.
struct FolderIndexPresentation: Equatable {
    enum ChipBadge: Equatable {
        case percent(Int)
        case ready
        case paused
        case warning
    }

    enum StageState: Equatable {
        case done
        case active
        case pending
    }

    struct StageRow: Equatable, Identifiable {
        let id: String
        let title: String
        let state: StageState
        let countText: String
        let durationText: String?
        let fraction: Double
    }

    struct ErrorRow: Equatable {
        let file: String
        let message: String
    }

    /// What the index leaves out on purpose (cloud-only files, the per-folder cap).
    struct Notice: Equatable, Identifiable {
        let id: String
        let systemImage: String
        let text: String
    }

    let folderName: String
    let fraction: Double
    let badge: ChipBadge
    let title: String
    let subtitle: String
    let etaText: String?
    let stages: [StageRow]
    let currentFile: String?
    let whyText: String?
    let errors: [ErrorRow]
    let errorCount: Int
    /// Searchable files the runtime read only partly (e.g. embedded objects not opened).
    let partials: [ErrorRow]
    let partialCount: Int
    let canPause: Bool
    let isPaused: Bool
    /// Skipped cloud-only files and the cap, from the runtime's `skipped` scalar.
    let skippedNotices: [Notice]
    /// State word next to the folder name once the pass is over or paused; nil while it runs.
    let chipLabel: String?

    /// Accessibility summary for the chip ring.
    var accessibilityLabel: String {
        switch badge {
        case .percent(let p): return String(localized: "\(folderName): \(p) percent searchable")
        case .ready: return String(localized: "\(folderName): all files searchable")
        case .paused: return String(localized: "\(folderName): indexing paused")
        case .warning: return String(localized: "\(folderName): \(errorCount) files could not be read")
        }
    }

    init(progress: FolderIndexProgress, folderPath: String) {
        folderName = (folderPath as NSString).lastPathComponent
        let total = progress.totalFiles
        let searchable = progress.searchableFiles
        fraction = progress.fraction
        let percent = Int((progress.fraction * 100).rounded(.down))
        isPaused = progress.stage == "paused"
        canPause = progress.isIndexing || isPaused
        errorCount = progress.errors.count
        skippedNotices = Self.notices(
            cloudOnlyFiles: progress.skipped?.cloudOnlyFiles ?? 0,
            limitReached: progress.skipped?.limitReached ?? false,
            maxFiles: progress.skipped?.maxFiles ?? 0
        )
        switch progress.stage {
        case "ready": badge = progress.errors.count > 0 ? .warning : .ready
        case "error": badge = .warning
        case "paused": badge = .paused
        default: badge = .percent(percent)
        }
        switch progress.stage {
        case "ready":
            title = String(localized: "\(folderName) is ready")
            subtitle = String(localized: "All \(Self.count(total)) files are searchable.")
        case "paused":
            title = String(localized: "Preparing \(folderName) is paused")
            subtitle = String(localized: "\(Self.count(searchable)) of \(Self.count(total)) files are already searchable.")
        case "error":
            title = String(localized: "\(folderName) could not be fully prepared")
            subtitle = String(localized: "\(Self.count(searchable)) of \(Self.count(total)) files are searchable.")
        case "idle":
            title = "\(folderName)"
            subtitle = String(localized: "Not prepared yet.")
        default:
            title = String(localized: "Preparing \(folderName)")
            subtitle = total > 0
                ? String(localized: "\(Self.count(searchable)) of \(Self.count(total)) files are already searchable.")
                : String(localized: "Looking through the folder…")
        }
        switch badge {
        case .ready: chipLabel = String(localized: "Index ready")
        case .paused: chipLabel = String(localized: "Paused")
        case .percent, .warning: chipLabel = nil
        }
        etaText = progress.isIndexing ? progress.etaSeconds.flatMap(Self.eta) : nil
        currentFile = progress.isIndexing ? progress.currentFile : nil
        stages = Self.stageRows(progress)
        whyText = progress.reason.flatMap(Self.why)
        errors = progress.errors.first.map(Self.errorRow)
        partials = (progress.partial?.first ?? []).map(Self.errorRow)
        partialCount = progress.partial?.count ?? 0
    }

    // MARK: - Stages

    private static func stageRows(_ p: FolderIndexProgress) -> [StageRow] {
        let order = ["scanning", "extracting", "embedding"]
        let activeIndex = order.firstIndex(of: p.stage)
        // Understanding runs alongside reading: a later stage with progress is active too.
        func state(_ index: Int, done: Bool, started: Bool = false) -> StageState {
            if p.stage == "ready" || done { return .done }
            if let activeIndex { return index < activeIndex ? .done : index == activeIndex || started ? .active : .pending }
            return .pending
        }
        let durations = p.durationsMs
        var rows: [StageRow] = [
            StageRow(
                id: "scanning",
                title: String(localized: "Finding files"),
                state: state(0, done: p.stages.scanning.total > 0 && p.stages.scanning.done >= p.stages.scanning.total),
                countText: String(localized: "\(count(p.stages.scanning.done)) files"),
                durationText: durations.flatMap { duration($0.scanning) },
                fraction: p.stages.scanning.total > 0 ? 1 : 0
            ),
            StageRow(
                id: "extracting",
                title: String(localized: "Reading contents"),
                state: state(1, done: p.stages.extracting.total > 0 && p.stages.extracting.done >= p.stages.extracting.total),
                countText: String(localized: "\(count(p.stages.extracting.done)) of \(count(p.stages.extracting.total))"),
                durationText: durations.flatMap { duration($0.extracting) },
                fraction: ratio(p.stages.extracting)
            )
        ]
        if p.stages.ocr.total > 0 {
            rows.append(StageRow(
                id: "ocr",
                title: String(localized: "Reading scans"),
                state: p.stage == "ready" || p.stages.ocr.done >= p.stages.ocr.total ? .done : .active,
                countText: String(localized: "\(count(p.stages.ocr.done)) pages"),
                durationText: durations.flatMap { duration($0.ocr) },
                fraction: ratio(p.stages.ocr)
            ))
        }
        rows.append(StageRow(
            id: "embedding",
            title: String(localized: "Understanding contents"),
            state: state(
                2,
                done: p.stages.embedding.total > 0 && p.stages.embedding.done >= p.stages.embedding.total,
                started: p.stages.embedding.done > 0
            ),
            countText: String(localized: "\(count(p.stages.embedding.done)) of \(count(p.stages.embedding.total))"),
            durationText: durations.flatMap { embeddingDuration($0) },
            fraction: ratio(p.stages.embedding)
        ))
        return rows
    }

    private static func ratio(_ c: FolderIndexProgress.StageCount) -> Double {
        c.total > 0 ? min(1, Double(c.done) / Double(c.total)) : 0
    }

    // MARK: - Copy

    static func count(_ n: Int) -> String {
        n.formatted(.number.locale(UiFormattingLocale.current()))
    }

    /// Rounded: "about 40 s", "about 3 min", "about 1 h 20 min".
    static func eta(_ seconds: Int) -> String? {
        guard seconds > 0 else { return nil }
        if seconds < 60 { return String(localized: "about \(max(10, Int((Double(seconds) / 10).rounded()) * 10)) s left") }
        let minutes = Int((Double(seconds) / 60).rounded())
        if minutes < 60 { return String(localized: "about \(minutes) min left") }
        let hours = minutes / 60
        let rest = Int((Double(minutes % 60) / 10).rounded()) * 10
        if rest == 0 || rest == 60 { return String(localized: "about \(hours + (rest == 60 ? 1 : 0)) h left") }
        return String(localized: "about \(hours) h \(rest) min left")
    }

    static func duration(_ ms: Double) -> String? {
        guard ms >= 1000 else { return nil }
        let seconds = Int((ms / 1000).rounded())
        return seconds < 60 ? String(localized: "\(seconds) s") : String(localized: "\(seconds / 60) min \(seconds % 60) s")
    }

    /// Model start is shown apart, so a cold start never reads as slow understanding.
    static func embeddingDuration(_ d: FolderIndexProgress.Durations) -> String? {
        let work = duration(d.embedding)
        guard let start = d.modelLoad.flatMap(duration) else { return work }
        return work.map { String(localized: "\($0) + \(start) start") } ?? String(localized: "\(start) start")
    }

    static func why(_ reason: FolderIndexProgress.Reason) -> String? {
        let tail = " " + String(localized: "Nothing leaves your Mac. You can already ask — files you ask about are prepared first.")
        switch reason.kind {
        case "ocr":
            let files = reason.files ?? 0
            let pages = reason.pages ?? 0
            let perPage = reason.secPerPage.map { $0.formatted(.number.precision(.fractionLength(1)).locale(UiFormattingLocale.current())) } ?? "?"
            return String(localized: "\(files) PDFs are scanned images (\(pages) pages so far). Mokun reads the text on each page, about \(perPage) s per page.") + tail
        case "large_files":
            let files = reason.files ?? 0
            let megabytes = (reason.bytes ?? 0) / (1024 * 1024)
            return String(localized: "\(files) large files (\(count(megabytes)) MB together) take longer to read.") + tail
        case "many_files":
            return String(localized: "The folder holds \(count(reason.files ?? 0)) files; each one is read once and then kept up to date.") + tail
        default:
            return nil
        }
    }

    // MARK: - Skipped files

    static func notices(cloudOnlyFiles: Int, limitReached: Bool, maxFiles: Int) -> [Notice] {
        var notices: [Notice] = []
        if cloudOnlyFiles > 0 {
            notices.append(Notice(id: "cloud", systemImage: "icloud.slash", text: cloudOnlyText(files: cloudOnlyFiles)))
        }
        if limitReached {
            notices.append(Notice(id: "cap", systemImage: "line.3.horizontal.decrease.circle", text: capText(maxFiles: maxFiles)))
        }
        return notices
    }

    static func cloudOnlyText(files: Int) -> String {
        String(localized: "\(files) files exist only in the cloud and are not downloaded.")
    }

    static func capText(maxFiles: Int) -> String {
        maxFiles > 0
            ? String(localized: "Mokun indexes at most \(count(maxFiles)) files per folder. The rest stays unsearchable.")
            : String(localized: "This folder has more files than Mokun indexes. The rest stays unsearchable.")
    }

    /// Runtime errors are "relative/path: message".
    static func errorRow(_ line: String) -> ErrorRow {
        guard let colon = line.range(of: ": ") else { return ErrorRow(file: "", message: line) }
        return ErrorRow(file: String(line[..<colon.lowerBound]), message: String(line[colon.upperBound...]))
    }
}

/// Copy for the dialog that asks before a folder is indexed (runtime
/// `getFolderIndexPlan`). Pure: formats the runtime's numbers. Without a plan
/// (the call failed, timed out or the runtime is older) it is a plain
/// confirmation — adding a folder never waits on an estimate.
struct FolderIndexPlanPresentation: Equatable {
    let title: String
    let summary: String
    /// Cost lines: duration, index size, files already indexed.
    let facts: [String]
    /// Cloud and cap hints, with icons.
    let notices: [FolderIndexPresentation.Notice]
    let confirmTitle: String
    let isLoading: Bool

    init(folderName: String, plan: FolderIndexPlan?, isLoading: Bool = false) {
        title = String(localized: "Add and index “\(folderName)”?")
        confirmTitle = String(localized: "Add and index")
        self.isLoading = isLoading && plan == nil
        guard let plan else {
            summary = isLoading
                ? String(localized: "Checking the folder…")
                : String(localized: "Mokun reads the files in this folder and makes them searchable. Indexing runs in the background and everything stays on this Mac.")
            facts = []
            notices = []
            return
        }
        if plan.files > 0 {
            let fileCount = String(localized: "\(plan.files) files")
            summary = "\(fileCount) · \(Self.sizeText(plan.sizeBytes))"
        } else {
            summary = String(localized: "No files to index in this folder right now. Files added later are picked up automatically.")
        }
        var lines: [String] = []
        if plan.files > 0 {
            if let time = Self.durationText(plan.estimatedSeconds) { lines.append(time) }
            if plan.estimatedIndexBytes > 0 {
                lines.append(String(localized: "The index needs roughly \(Self.sizeText(plan.estimatedIndexBytes)) on this Mac."))
            }
        }
        if plan.alreadyIndexedFiles > 0 {
            lines.append(String(localized: "\(plan.alreadyIndexedFiles) files of this folder are already indexed."))
        }
        self.facts = lines
        var hints: [FolderIndexPresentation.Notice] = []
        if plan.cloudOnlyFiles > 0 {
            hints.append(.init(id: "cloud", systemImage: "icloud.slash", text: FolderIndexPresentation.cloudOnlyText(files: plan.cloudOnlyFiles)))
        } else if plan.cloudFolder {
            hints.append(.init(
                id: "cloud",
                systemImage: "icloud.slash",
                text: String(localized: "This folder is synced from the cloud. Files that exist only online are skipped, never downloaded.")
            ))
        }
        if plan.truncated {
            hints.append(.init(id: "cap", systemImage: "line.3.horizontal.decrease.circle", text: FolderIndexPresentation.capText(maxFiles: plan.maxFiles)))
        }
        self.notices = hints
    }

    static func sizeText(_ bytes: Int) -> String {
        ByteCountFormatter.string(fromByteCount: Int64(max(0, bytes)), countStyle: .file)
    }

    /// "First pass takes about 12 min in the background." — nil when the runtime cannot estimate.
    static func durationText(_ seconds: Double?) -> String? {
        guard let seconds, seconds.isFinite, seconds >= 0 else { return nil }
        if seconds < 60 { return String(localized: "First pass takes less than a minute in the background.") }
        let duration = FolderTranscriptionModel.durationText(Int(seconds.rounded()))
        return String(localized: "First pass takes about \(duration) in the background.")
    }
}
