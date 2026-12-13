import Foundation

/// Messages to persist, handed to the cache's serial writer.
struct ChatCacheSnapshot: @unchecked Sendable {
    let messages: [ChatMessage]
    let sessionId: String
}

/// The not-yet-written transcript of the chat on screen (debounce state).
struct ChatCachePending {
    private var snapshot: ChatCacheSnapshot?

    mutating func stage(_ next: ChatCacheSnapshot) { snapshot = next }

    mutating func take() -> ChatCacheSnapshot? {
        defer { snapshot = nil }
        return snapshot
    }

    /// The pending snapshot when it belongs to a chat other than `sessionId`
    /// (the user moved on, so it has to be written now); otherwise leaves it.
    mutating func take(unlessFor sessionId: String?) -> ChatCacheSnapshot? {
        guard let pending = snapshot, pending.sessionId != sessionId else { return nil }
        return take()
    }
}

/// On-device cache so the app isn't blank when the Mac is unreachable: the
/// project/chat list and each opened chat's messages are persisted and shown
/// (read-only) until a live connection replaces them. Files live in Caches.
enum ChatCache {
    private static let dir: URL = {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("mokun-chat-cache", isDirectory: true)
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(
            at: base.appendingPathComponent("messages"), withIntermediateDirectories: true)
        return base
    }()

    /// One writer for every transcript: writes land in the order they were
    /// requested, so a slow older write cannot replace a newer one.
    private static let writeQueue = DispatchQueue(label: "dev.mokun.companion.chat-cache", qos: .utility)

    /// Transcript files kept on disk; the least recently written ones beyond it are deleted.
    /// @provenance design
    static let maxTranscripts = 60

    private static let encoder = JSONEncoder()
    private static let decoder = JSONDecoder()

    // MARK: Sessions list

    static func saveSessions(_ sessions: [SessionSummary]) {
        guard let data = try? encoder.encode(sessions) else { return }
        try? data.write(to: dir.appendingPathComponent("sessions.json"), options: .atomic)
    }

    static func loadSessions() -> [SessionSummary] {
        guard let data = try? Data(contentsOf: dir.appendingPathComponent("sessions.json")),
              let s = try? decoder.decode([SessionSummary].self, from: data) else { return [] }
        return s
    }

    // MARK: Per-chat messages

    private static func safeName(_ id: String) -> String {
        id.replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "_", options: .regularExpression)
    }

    static func saveMessages(_ messages: [ChatMessage], for sessionId: String) {
        // Own encoder: this runs on a background queue while the shared one serves the main actor.
        guard !sessionId.isEmpty, !messages.isEmpty,
              let data = try? JSONEncoder().encode(messages) else { return }
        let url = dir.appendingPathComponent("messages/\(safeName(sessionId)).json")
        try? data.write(to: url, options: .atomic)
        evictOldTranscripts(in: dir.appendingPathComponent("messages"), keeping: maxTranscripts)
    }

    /// Names of the files to delete so that `keep` remain: the oldest by modification time.
    static func evictionVictims(_ files: [(name: String, modified: Date)], keep: Int) -> [String] {
        guard files.count > keep else { return [] }
        return files.sorted { $0.modified > $1.modified }.dropFirst(max(keep, 0)).map(\.name)
    }

    static func evictOldTranscripts(in directory: URL, keeping keep: Int) {
        let keys: [URLResourceKey] = [.contentModificationDateKey]
        guard let urls = try? FileManager.default.contentsOfDirectory(
            at: directory, includingPropertiesForKeys: keys) else { return }
        let files = urls.map { url in
            (name: url.lastPathComponent,
             modified: (try? url.resourceValues(forKeys: Set(keys)))?.contentModificationDate ?? .distantPast)
        }
        for name in evictionVictims(files, keep: keep) {
            try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
        }
    }

    /// Forgets everything cached: the lists and every transcript. The cache is not keyed by Mac, so
    /// removing a Mac drops it all rather than leaving that Mac's chats on the phone.
    static func purgeAll() {
        writeQueue.sync {
            try? FileManager.default.removeItem(at: dir.appendingPathComponent("sessions.json"))
            let messages = dir.appendingPathComponent("messages", isDirectory: true)
            try? FileManager.default.removeItem(at: messages)
            try? FileManager.default.createDirectory(at: messages, withIntermediateDirectories: true)
        }
    }

    static func saveInBackground(_ snapshot: ChatCacheSnapshot) {
        writeQueue.async { saveMessages(snapshot.messages, for: snapshot.sessionId) }
    }

    /// Blocks until the write (and every write queued before it) is done.
    static func saveAndWait(_ snapshot: ChatCacheSnapshot) {
        writeQueue.sync { saveMessages(snapshot.messages, for: snapshot.sessionId) }
    }

    static func loadMessages(for sessionId: String) -> [ChatMessage] {
        let url = dir.appendingPathComponent("messages/\(safeName(sessionId)).json")
        guard let data = try? Data(contentsOf: url),
              let m = try? decoder.decode([ChatMessage].self, from: data) else { return [] }
        return m
    }
}
