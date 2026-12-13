import Foundation

/// Copy and shape for the project group › Index. Pure: renders the runtime's
/// `getProjectKnowledgeStatus` breakdown and the `folderIndexProgress` scalar
/// as-is — no client-side walking, counting or re-attribution of files.
struct KnowledgeIndexPresentation: Equatable {
    struct ErrorRow: Equatable {
        /// Absolute path (opens in Finder).
        let path: String
        /// Path inside its folder, as the list shows it.
        let file: String
        let message: String
    }

    struct Row: Equatable, Identifiable {
        enum State: Equatable {
            case ready
            case notIndexedYet
            case issues(Int)
        }

        let id: String
        let title: String
        let kindText: String
        /// Folder path for display (`~/…`), or an explanation for the leftover row.
        let detail: String
        let countsText: String
        let indexedText: String?
        let state: State
        let errors: [ErrorRow]
        /// Folder to reveal in Finder; nil for the leftover row.
        let folderPath: String?
    }

    /// The pass that is running right now (one pass covers every folder).
    struct Activity: Equatable {
        let title: String
        let subtitle: String
        let fraction: Double
        let etaText: String?
        let isPaused: Bool
    }

    /// What the index occupies on this Mac; the rebuild / delete actions hang off it.
    struct Storage: Equatable {
        let sizeText: String
        /// "12,000 of 54,633", or "Off" when embeddings are disabled; nil when the runtime does not say.
        let embeddedText: String?
        let canRebuild: Bool
    }

    enum Empty: Equatable {
        case none
        case searchOff
        case nothingIndexed
    }

    let rows: [Row]
    let empty: Empty
    let activity: Activity?
    /// nil for a runtime that does not report the index size.
    let storage: Storage?

    init(
        status: MokunAPIService.ProjectKnowledgeStatus,
        progress: FolderIndexProgress?,
        now: Date = Date(),
        home: String = NSHomeDirectory()
    ) {
        activity = status.enabled
            ? Self.activity(progress, statusPaused: status.paused == true, indexedFiles: status.fileCount)
            : nil
        storage = status.storageBytes.map { bytes in
            Storage(
                sizeText: FolderIndexPlanPresentation.sizeText(bytes),
                embeddedText: Self.embeddedText(status),
                canRebuild: status.enabled
            )
        }
        guard status.enabled else {
            rows = []
            empty = .searchOff
            return
        }
        var rows = (status.sources ?? []).map { source in
            Self.row(source, now: now, home: home)
        }
        if let other = status.other {
            rows.append(Self.leftoverRow(other, now: now))
        }
        self.rows = rows
        empty = rows.isEmpty ? .nothingIndexed : .none
    }

    // MARK: - Rows

    private static func row(
        _ source: MokunAPIService.ProjectKnowledgeStatus.Source,
        now: Date,
        home: String
    ) -> Row {
        Row(
            id: source.path,
            title: source.label,
            kindText: kindText(source.kind),
            detail: abbreviate(source.path, home: home),
            countsText: countsText(files: source.fileCount, chunks: source.chunkCount),
            indexedText: source.lastIndexedAt.map { String(localized: "Indexed \(MokunRelativeAge.text(sinceMilliseconds: $0, now: now))") },
            state: state(files: source.fileCount, errors: source.errorCount),
            errors: source.errors.map { errorRow($0, root: source.path) },
            folderPath: source.path
        )
    }

    private static func leftoverRow(
        _ stats: MokunAPIService.ProjectKnowledgeStatus.FileStats,
        now: Date
    ) -> Row {
        Row(
            id: "other",
            title: String(localized: "Earlier folders"),
            kindText: String(localized: "No longer open"),
            detail: String(localized: "Files from folders no open chat uses any more. They stay searchable."),
            countsText: countsText(files: stats.fileCount, chunks: stats.chunkCount),
            indexedText: stats.lastIndexedAt.map { String(localized: "Indexed \(MokunRelativeAge.text(sinceMilliseconds: $0, now: now))") },
            state: state(files: stats.fileCount, errors: stats.errorCount),
            errors: stats.errors.map { errorRow($0, root: nil) },
            folderPath: nil
        )
    }

    private static func state(files: Int, errors: Int) -> Row.State {
        if errors > 0 { return .issues(errors) }
        return files > 0 ? .ready : .notIndexedYet
    }

    static func kindText(_ kind: String) -> String {
        switch kind {
        case "document": return String(localized: "Project documents")
        case "code": return String(localized: "Repository")
        default: return String(localized: "Folder")
        }
    }

    static func countsText(files: Int, chunks: Int) -> String {
        guard files > 0 else { return String(localized: "Not indexed yet") }
        return String(localized: "\(files) files · \(chunks) passages")
    }

    private static func errorRow(
        _ error: MokunAPIService.ProjectKnowledgeStatus.FileError,
        root: String?
    ) -> ErrorRow {
        var file = (error.path as NSString).lastPathComponent
        if let root, error.path.hasPrefix(root + "/") {
            file = String(error.path.dropFirst(root.count + 1))
        }
        return ErrorRow(path: error.path, file: file, message: error.error)
    }

    static func abbreviate(_ path: String, home: String) -> String {
        guard !home.isEmpty, path == home || path.hasPrefix(home + "/") else { return path }
        return "~" + path.dropFirst(home.count)
    }

    // MARK: - Activity

    private static func activity(_ progress: FolderIndexProgress?, statusPaused: Bool, indexedFiles: Int) -> Activity? {
        let searchable = FolderIndexPresentation.count(progress?.searchableFiles ?? 0)
        let total = FolderIndexPresentation.count(progress?.totalFiles ?? 0)
        if statusPaused || progress?.stage == "paused" {
            let subtitle: String
            if indexedFiles == 0 {
                subtitle = String(localized: "The index is empty. Resume to index your folders again.")
            } else if let progress, progress.totalFiles > 0 {
                subtitle = String(localized: "\(searchable) of \(total) files are already searchable.")
            } else {
                subtitle = String(localized: "New and changed files wait until you resume.")
            }
            return Activity(
                title: String(localized: "Indexing is paused"),
                subtitle: subtitle,
                fraction: progress?.fraction ?? 0,
                etaText: nil,
                isPaused: true
            )
        }
        guard let progress, progress.isIndexing else { return nil }
        return Activity(
            title: String(localized: "Indexing…"),
            subtitle: progress.totalFiles > 0
                ? String(localized: "\(searchable) of \(total) files are already searchable.")
                : String(localized: "Looking through the folders…"),
            fraction: progress.fraction,
            etaText: progress.etaSeconds.flatMap(FolderIndexPresentation.eta),
            isPaused: false
        )
    }

    // MARK: - Status line

    /// The one line the Knowledge tab's Sources shows: off, paused, running or ready, with the searchable files.
    static func statusLine(_ status: MokunAPIService.ProjectKnowledgeStatus, progress: FolderIndexProgress?) -> String {
        guard status.enabled else { return String(localized: "Document search is off") }
        let files = FolderIndexPresentation.count(status.fileCount)
        if let activity = activity(progress, statusPaused: status.paused == true, indexedFiles: status.fileCount) {
            return activity.isPaused
                ? String(localized: "Indexing is paused · \(files) files searchable")
                : String(localized: "Indexing… · \(files) files searchable")
        }
        return status.fileCount == 0 ? String(localized: "Nothing indexed yet") : String(localized: "\(files) files searchable")
    }

    // MARK: - Storage

    private static func embeddedText(_ status: MokunAPIService.ProjectKnowledgeStatus) -> String? {
        if status.embeddingsEnabled == false { return String(localized: "Off") }
        guard let embedded = status.embeddedChunkCount else { return nil }
        let done = FolderIndexPresentation.count(embedded)
        let total = FolderIndexPresentation.count(status.embeddableChunkCount ?? status.chunkCount)
        return String(localized: "\(done) of \(total)")
    }

    static func rebuildMessage() -> String {
        String(localized: "Mokun deletes the current index and reads all folders again from scratch. Search finds less until it has caught up, and large folders can take a while. Your files are not changed.")
    }

    static func deleteMessage(sizeText: String) -> String {
        String(localized: "Mokun deletes the whole index and frees about \(sizeText). Indexing stays paused, so nothing is read again until you resume it. Your files are not changed.")
    }
}
