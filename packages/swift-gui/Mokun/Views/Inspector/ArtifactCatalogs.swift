import MokunGUIKit
import Foundation

/// The chat Overview's files for one session, grouped the way the panel shows them. A file this chat kept in
/// the project stays in its group (`isKept`): it is still this chat's work.
struct ChatFileCatalog: Equatable {
    /// Session `artifacts/`, and the files kept from there.
    var created: [InspectorArtifact] = []
    /// Session `skill_output/`, and the files kept from there.
    var skillOutput: [InspectorArtifact] = []
    /// Session `uploads/`, legacy upload paths from the transcript, Image Playground output.
    var uploaded: [InspectorArtifact] = []
    /// Kept in the project by another chat, or handed over by a design: the project's files, not this chat's.
    var otherKept: [InspectorArtifact] = []

    static let empty = ChatFileCatalog()

    /// This chat's own files.
    var chatFiles: [InspectorArtifact] { created + skillOutput + uploaded }
    var all: [InspectorArtifact] { chatFiles + otherKept }
    /// What this chat kept in the project.
    var keptByChat: [InspectorArtifact] { chatFiles.filter(\.isKept) }

    /// Files this chat produced — drives the inspector's unread dot.
    var generatedIds: Set<String> { Set((created + skillOutput).map(\.id)) }

    /// HTML this chat created — the only files the inspector auto-pins.
    var createdHTML: [InspectorArtifact] { created.filter { $0.kind == .html } }

    /// Every chat file the Canvas renders (`CanvasRenderer`), in catalog order.
    var canvasFiles: [InspectorArtifact] {
        (created + skillOutput + uploaded + otherKept).filter { CanvasRenderer.canOpen(path: $0.path) }
    }
}

/// Builds `ChatFileCatalog` from the runtime listing (`listChatFiles`, the
/// disk truth) merged with the transcript, which adds presentation metadata
/// (which tool wrote a file, in which message) and covers files written since
/// the last listing. The client never walks the chat folders itself.
enum ArtifactCatalog {
    /// Repeat calls with an unchanged transcript and listing return the previous
    /// result: a collect pass regex-scans every message. `fingerprint` is the
    /// state's `transcriptFingerprint` when the caller already holds it.
    static func collect(from state: AgentState?, listing: ChatFilesListing?, fingerprint: Int? = nil) -> ChatFileCatalog {
        guard let state else { return .empty }
        // A listing for another session never merges (late response after a switch).
        let listing = listing?.sessionId == state.sessionId ? listing : nil
        var hasher = Hasher()
        hasher.combine(fingerprint ?? transcriptFingerprint(of: state))
        hasher.combine(listing)
        let key = hasher.finalize()
        if let hit = memo.value(for: key) { return hit }
        let catalog = collectUncached(from: state, listing: listing)
        memo.store(catalog, for: key)
        return catalog
    }

    /// Everything `collectUncached` reads from the state (O(messages), no text scan).
    static func transcriptFingerprint(of state: AgentState) -> Int {
        var hasher = fingerprintHasher(of: state)
        for message in state.messages { combine(message, into: &hasher) }
        return hasher.finalize()
    }

    /// The state-level part of the fingerprint; `combine` then feeds each message in order.
    static func fingerprintHasher(of state: AgentState) -> Hasher {
        var hasher = Hasher()
        hasher.combine(state.sessionId)
        hasher.combine(state.workspaceRoot)
        hasher.combine(state.attachments.count)
        for attachment in state.attachments { hasher.combine(attachment.originalPath) }
        return hasher
    }

    static func combine(_ message: StoreMessage, into hasher: inout Hasher) {
        hasher.combine(message.id)
        hasher.combine(message.text.utf8.count)
        hasher.combine(message.presentation?.targetPath)
        hasher.combine(message.presentation?.actions)
        hasher.combine(message.presentation?.writtenFiles)
        hasher.combine(message.attachmentPaths)
        hasher.combine(message.documentAttachments?.count ?? 0)
    }

    private static let memo = ArtifactCatalogMemo()

    private enum Group {
        case created, skillOutput, uploaded, otherKept
    }

    private struct Entry {
        var artifact: InspectorArtifact
        var group: Group
        var modifiedAt: Double?
    }

    private static func group(forRef ref: String?) -> Group? {
        guard let ref else { return nil }
        let top = ref.split(separator: "/", maxSplits: 1).first.map(String.init) ?? ref
        switch top {
        case "artifacts": return .created
        case "skill_output": return ref.hasPrefix("skill_output/tmp/") ? nil : .skillOutput
        case "uploads": return .uploaded
        case ChatFileRoots.libraryFolder: return .otherKept
        default: return nil
        }
    }

    /// A library file this chat kept stays in the group it came from (`keptFrom`); another chat's is the project's.
    private static func group(of file: ChatFileEntry, sessionId: String?) -> Group? {
        guard file.isKept else { return group(forRef: file.path) }
        guard let sessionId, file.sourceSessionId == sessionId else { return .otherKept }
        return file.keptFrom?.hasPrefix("skill_output/") == true ? .skillOutput : .created
    }

    private static func collectUncached(from state: AgentState, listing: ChatFilesListing?) -> ChatFileCatalog {
        let roots = listing.map { ChatFileRoots(listing: $0, projectRoot: state.workspaceRoot) }
            ?? ChatFileRoots(projectRoot: state.workspaceRoot, sessionId: state.sessionId.nilIfEmpty)
        let redirects = listing?.keptRedirects ?? [:]
        var entries: [String: Entry] = [:]
        var order: [String] = []

        func insert(_ entry: Entry, key: String) {
            if entries[key] == nil { order.append(key) }
            entries[key] = entry
        }

        /// A file this chat kept moved; messages of earlier turns still name its old place.
        func redirected(_ key: String) -> String { redirects[key] ?? key }

        /// Uploads are user files: any existing path counts, wherever it lives
        /// (session `uploads/`, legacy project-level `uploads/<slug>/`).
        func addUpload(_ raw: String?, source: String) {
            guard let raw, let path = roots.absolutePath(raw) else { return }
            let key = redirected(ChatDeliverablePolicy.standardizedAbsolutePath(path))
            guard isExistingFile(key), entries[key] == nil else { return }
            let ref = roots.ref(forAbsolutePath: key)
            let group = group(forRef: ref) ?? .uploaded
            insert(
                Entry(
                    artifact: InspectorArtifact(id: key, path: key, source: source, origin: group == .uploaded ? .uploaded : .generated, ref: ref),
                    group: group
                ),
                key: key
            )
        }

        /// Generated files count only inside the session's deliverable areas or the library.
        func addGenerated(_ raw: String?, source: String, messageId: String) {
            guard let raw, let path = roots.absolutePath(raw) else { return }
            let key = redirected(ChatDeliverablePolicy.standardizedAbsolutePath(path))
            guard entries[key] == nil, !key.contains("/.mokun/"), !key.contains("/.git/") else { return }
            let ref = roots.ref(forAbsolutePath: key)
            guard let group = group(forRef: ref), group != .uploaded, isExistingFile(key) else { return }
            insert(
                Entry(
                    artifact: InspectorArtifact(id: key, path: key, source: source, origin: .generated, sourceMessageId: messageId, ref: ref),
                    group: group
                ),
                key: key
            )
        }

        // Picked references (browser elements) are context, not files.
        for attachment in state.attachments where attachment.reference == nil {
            addUpload(attachment.originalPath, source: attachment.label.nilIfEmpty ?? String(localized: "Attachment"))
        }
        for message in state.messages {
            for path in message.attachmentPaths ?? [] {
                addUpload(path, source: String(localized: "User upload"))
            }
            for document in message.documentAttachments ?? [] where document.reference == nil {
                addUpload(document.originalPath, source: document.filename)
            }
            guard message.isTool || message.isAssistant else { continue }
            let source = message.toolName?.nilIfEmpty ?? String(localized: "Generated file")
            for path in message.presentation?.writtenFiles ?? [] {
                addGenerated(path, source: source, messageId: message.id)
            }
            addGenerated(message.presentation?.targetPath, source: source, messageId: message.id)
            for action in message.presentation?.actions ?? [] {
                let trimmed = action.trimmingCharacters(in: .whitespacesAndNewlines)
                if trimmed.lowercased().hasPrefix("path:") {
                    addGenerated(String(trimmed.dropFirst(5)).trimmingCharacters(in: .whitespaces), source: source, messageId: message.id)
                }
            }
            for path in textPaths(of: message) {
                addGenerated(path, source: source, messageId: message.id)
            }
        }

        // The runtime listing is the disk truth: it adds every file the
        // transcript never named and carries the kept state.
        for file in listing?.entries ?? [] {
            let key = ChatDeliverablePolicy.standardizedAbsolutePath(file.absolutePath)
            guard let group = group(of: file, sessionId: listing?.sessionId) else { continue }
            if var existing = entries[key] {
                existing.artifact.ref = file.path
                existing.artifact.apply(file)
                existing.group = group
                existing.modifiedAt = file.modifiedAt
                entries[key] = existing
                continue
            }
            let source: String
            switch group {
            case .created: source = String(localized: "Generated file")
            case .skillOutput: source = String(localized: "Skill output")
            case .uploaded: source = String(localized: "User upload")
            case .otherKept: source = String(localized: "In the project")
            }
            var artifact = InspectorArtifact(
                id: key,
                path: key,
                source: source,
                origin: group == .uploaded ? .uploaded : .generated,
                ref: file.path
            )
            artifact.apply(file)
            insert(Entry(artifact: artifact, group: group, modifiedAt: file.modifiedAt), key: key)
        }

        // Newest first, like the listing. Transcript-only entries (written
        // since the last listing) read their date from disk.
        let sorted = order.compactMap { entries[$0] }.map { entry -> Entry in
            var entry = entry
            if entry.modifiedAt == nil { entry.modifiedAt = modificationMillis(of: entry.artifact.path) }
            return entry
        }.sorted { ($0.modifiedAt ?? 0) > ($1.modifiedAt ?? 0) }

        var catalog = ChatFileCatalog()
        for entry in sorted {
            switch entry.group {
            case .created: catalog.created.append(entry.artifact)
            case .skillOutput: catalog.skillOutput.append(entry.artifact)
            case .uploaded: catalog.uploaded.append(entry.artifact)
            case .otherKept: catalog.otherKept.append(entry.artifact)
            }
        }
        return catalog
    }

    private static func isExistingFile(_ path: String) -> Bool {
        var isDirectory: ObjCBool = false
        return FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory) && !isDirectory.boolValue
    }

    private static func modificationMillis(of path: String) -> Double? {
        let values = try? URL(fileURLWithPath: path).resourceValues(forKeys: [.contentModificationDateKey])
        return values?.contentModificationDate.map { $0.timeIntervalSince1970 * 1000 }
    }

    // Compiled once: collect() scans every message, and each message needs these six patterns.
    private static let absolutePathRegex = try? NSRegularExpression(
        // Match any absolute path — not just /Users or /var.
        // Require at least one directory separator and a non-whitespace tail.
        pattern: #"(?<![a-zA-Z0-9])(/(?:[^\s,;:)>\]\"'\\])+)"#
    )

    private static func absolutePaths(in text: String) -> [String] {
        guard text.contains("/"), let regex = absolutePathRegex else { return [] }
        let range = NSRange(text.startIndex..<text.endIndex, in: text)
        return regex.matches(in: text, range: range).compactMap { match in
            guard let matchRange = Range(match.range(at: 1), in: text) else { return nil }
            let raw = String(text[matchRange])
                .trimmingCharacters(in: CharacterSet(charactersIn: ".,;:)]}'\"`"))
            // Must look like a file path: contain a separator and have a plausible extension or basename
            guard raw.contains("/"), raw.count > 2 else { return nil }
            return raw
        }
    }

    private static let relativeArtifactPathRegexes: [(NSRegularExpression, Int)] = {
        // Broad extension list covering every common format.
        // Code / markup
        let code    = "html|htm|xhtml|md|markdown|rst|adoc|tex|bib|css|scss|sass|less|js|jsx|mjs|cjs|ts|tsx|json|json5|jsonl|ndjson|xml|svg|yaml|yml|toml|ini|cfg|conf|env|properties|gitignore|editorconfig"
        let prog    = "py|pyw|ipynb|rb|gemspec|go|rs|c|h|cc|cpp|cxx|hpp|java|kt|kts|cs|vb|fs|fsx|swift|m|mm|php|lua|r|dart|ex|exs|erl|hrl|hs|ml|mli|clj|cljs|zig|sql|sh|zsh|bash|fish|ps1|psd1|psm1|makefile|dockerfile|containerfile|tf|hcl|nix|wasm|proto|graphql|gql"
        // Documents / office
        let docs    = "pdf|txt|csv|log|rtf|docx|doc|docm|dotx|odt|pptx|ppt|pptm|potx|odp|xlsx|xls|xlsm|xltx|ods|pages|numbers|key|epub|mobi|azw3"
        // Images
        let images  = "png|jpg|jpeg|gif|webp|bmp|ico|tiff|tif|heic|heif|avif|raw|svg"
        // Audio / video
        let media   = "mp4|mov|avi|mkv|webm|m4v|flv|wmv|ogv|mp3|wav|aac|flac|ogg|m4a|wma|opus|aiff"
        // Archives / data
        let data    = "zip|tar|gz|tgz|bz2|xz|7z|rar|dmg|iso|db|sqlite|sqlite3|parquet|arrow|feather|pkl|npy|npz|mat|hdf5|h5"
        let allExt  = [code, prog, docs, images, media, data].joined(separator: "|")

        let patterns: [(String, Int)] = [
            // Verb-prefixed relative paths: "→ output.pptx", "Created report.xlsx"
            (#"(?:(?:→|Wrote|Edited|Created|Updated|Saved|Generated|Built|Output)\s+)([A-Za-z0-9_./ -]+?\.(?:\#(allExt)))"#, 1),
            // Git diff headers
            (#"(?:\+\+\+|---)\s+[ab]/([A-Za-z0-9_./ -]+?\.(?:\#(allExt)))"#, 1),
            // JSON "path" key — accept any extension since the key is a strong signal
            (#""(?:path|file|filename|output|dest|destination)"\s*:\s*"([^"/][^"]*?\.[a-zA-Z0-9]{1,8})""#, 1),
            // Backtick-quoted filenames with known extensions
            (#"`([A-Za-z0-9_./ -]+?\.(?:\#(allExt)))`"#, 1),
            // Bare logical deliverable paths (assistant markdown / dual-channel summaries)
            (#"\b((?:artifacts|skill_output)/[A-Za-z0-9_./ -]+?\.(?:\#(allExt)))\b"#, 1),
        ]
        return patterns.compactMap { pattern, captureGroup in
            (try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive])).map { ($0, captureGroup) }
        }
    }()

    /// Paths a message's text names. The scan (six regexes over the whole text)
    /// dominates a catalog rebuild, so a row is scanned once per text and a new
    /// transcript row costs one scan, not one per row.
    private static func textPaths(of message: StoreMessage) -> [String] {
        let stamp = message.text.hashValue
        if let paths = pathMemo.paths(of: message.id, stamp: stamp) { return paths }
        let paths = absolutePaths(in: message.text) + relativeArtifactPaths(in: message.text)
        pathMemo.store(paths, of: message.id, stamp: stamp)
        return paths
    }

    private static let pathMemo = MessagePathMemo()

    private static func relativeArtifactPaths(in text: String) -> [String] {
        guard text.contains(".") else { return [] }
        var paths: [String] = []
        for (regex, captureGroup) in relativeArtifactPathRegexes {
            let range = NSRange(text.startIndex..<text.endIndex, in: text)
            for match in regex.matches(in: text, range: range) {
                guard match.numberOfRanges > captureGroup,
                      let matchRange = Range(match.range(at: captureGroup), in: text) else { continue }
                let candidate = String(text[matchRange])
                    .trimmingCharacters(in: CharacterSet(charactersIn: " \n\t\r\"'`.,;:)]}"))
                guard !candidate.hasPrefix("/"),
                      !candidate.hasPrefix("http://"),
                      !candidate.hasPrefix("https://"),
                      !candidate.contains("..") else { continue }
                paths.append(candidate)
            }
        }

        return Array(Set(paths))
    }
}

/// Paths found in message texts, by message id and a hash of the text.
/// Bounded: past the cap the oldest scans are forgotten and redone on demand.
private final class MessagePathMemo: @unchecked Sendable {
    private let lock = NSLock()
    private var entries: [String: (stamp: Int, paths: [String])] = [:]
    private var order: [String] = []
    private let capacity = 2048

    func paths(of id: String, stamp: Int) -> [String]? {
        lock.lock()
        defer { lock.unlock() }
        guard let entry = entries[id], entry.stamp == stamp else { return nil }
        return entry.paths
    }

    func store(_ paths: [String], of id: String, stamp: Int) {
        lock.lock()
        defer { lock.unlock() }
        if entries.updateValue((stamp, paths), forKey: id) == nil { order.append(id) }
        if order.count > capacity {
            let evicted = order.prefix(order.count - capacity)
            for key in evicted { entries[key] = nil }
            order.removeFirst(evicted.count)
        }
    }
}

/// Small thread-safe LRU for `ArtifactCatalog.collect` (canvas, inspector and
/// timeline read it with a handful of distinct states).
private final class ArtifactCatalogMemo: @unchecked Sendable {
    private let lock = NSLock()
    private var entries: [(key: Int, value: ChatFileCatalog)] = []
    private let capacity = 4

    func value(for key: Int) -> ChatFileCatalog? {
        lock.lock()
        defer { lock.unlock() }
        guard let index = entries.firstIndex(where: { $0.key == key }) else { return nil }
        let entry = entries.remove(at: index)
        entries.append(entry)
        return entry.value
    }

    func store(_ value: ChatFileCatalog, for key: Int) {
        lock.lock()
        defer { lock.unlock() }
        entries.removeAll { $0.key == key }
        entries.append((key, value))
        if entries.count > capacity { entries.removeFirst(entries.count - capacity) }
    }
}
