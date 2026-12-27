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

extension ChatFileEntry {
    /// The group a chat's file list shows the entry in (runtime `chat-file-category.ts`).
    /// Only `listChatFiles` entries carry one; project listings and search hits have none.
    enum Category: String, Sendable {
        case created, skill, uploaded, library
    }
}

/// Builds `ChatFileCatalog` from the runtime listing (`listChatFiles`, the
/// disk truth, grouped by its `category`) merged with the transcript's uploads and
/// `writtenFiles`, which say which tool wrote a file in which message and cover files
/// written since the last listing. The client never walks the chat folders itself.
enum ArtifactCatalog {
    /// Repeat calls with an unchanged transcript and listing return the previous
    /// result: a collect pass reads the disk. `fingerprint` is the state's
    /// `transcriptFingerprint` when the caller already holds it.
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

    /// Everything `collectUncached` reads from the state (O(messages)).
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

    /// Group of a transcript path the listing has not named yet, by the area of its ref.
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

    private static func group(for category: ChatFileEntry.Category) -> Group {
        switch category {
        case .created: return .created
        case .skill: return .skillOutput
        case .uploaded: return .uploaded
        case .library: return .otherKept
        }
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
        }

        // The runtime listing is the disk truth: it adds every file the
        // transcript never named and carries the kept state.
        for file in listing?.entries ?? [] {
            let key = ChatDeliverablePolicy.standardizedAbsolutePath(file.absolutePath)
            guard let group = file.category.map(group(for:)) else { continue }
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
