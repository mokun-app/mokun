import MokunGUIKit
import Foundation
import os

/// Messages and plan to persist, handed to the cache's serial writer.
struct ChatCacheSnapshot: @unchecked Sendable {
    let messages: [ChatMessage]
    let sessionId: String
    var todos: [CompanionTodo]? = nil
}

/// A chat as read offline: its transcript and the plan it had.
struct CachedTranscript: Codable {
    var messages: [ChatMessage]
    var todos: [CompanionTodo]?
}

/// The not-yet-written transcript of the chat on screen (debounce state).
struct ChatCachePending {
    private var snapshot: ChatCacheSnapshot?

    mutating func stage(_ next: ChatCacheSnapshot) { snapshot = next }

    /// Forgets the pending snapshot of a chat that is gone, so it is not written back.
    mutating func drop(_ sessionIds: Set<String>) {
        if let pending = snapshot, sessionIds.contains(pending.sessionId) { snapshot = nil }
    }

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

/// On-device cache so the phone stays useful when the Mac is unreachable: the chat list, every
/// transcript the person opened or the prefetch fetched, the plan, the activity sheet's step data
/// and pictures. One folder per paired Mac in Application Support (`OfflineStore`), so two Macs never
/// mix and removing a Mac drops only its own files.
enum ChatCache {
    private static let active = OSAllocatedUnfairLock<UUID?>(initialState: nil)

    /// Parent of the per-Mac folders; tests point it at a temporary directory.
    nonisolated(unsafe) static var baseDirectory: URL = FileManager.default
        .urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("OfflineCache", isDirectory: true)

    /// Where the previous build kept its single, unkeyed cache.
    nonisolated(unsafe) static var legacyDirectory: URL = FileManager.default
        .urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("mokun-chat-cache", isDirectory: true)

    /// One writer for every file: writes land in the order they were
    /// requested, so a slow older write cannot replace a newer one.
    private static let writeQueue = DispatchQueue(label: "dev.mokun.companion.chat-cache", qos: .utility)

    private static let decoder = JSONDecoder()

    // MARK: Scope

    /// Makes `hostId` the Mac whose files every call below reads and writes. The first Mac to be
    /// activated inherits what the previous, unkeyed cache held.
    static func activate(_ hostId: UUID?) {
        active.withLock { $0 = hostId }
        guard let store = store(), FileManager.default.fileExists(atPath: legacyDirectory.path) else { return }
        migrateLegacy(from: legacyDirectory, into: store)
    }

    static var activeHost: UUID? { active.withLock { $0 } }

    static func store(for hostId: UUID) -> OfflineStore {
        let store = OfflineStore(root: baseDirectory.appendingPathComponent(hostId.uuidString, isDirectory: true))
        store.prepare()
        return store
    }

    static func store() -> OfflineStore? { activeHost.map(store(for:)) }

    /// Moves the old cache's list and transcripts under `store` and deletes the old folder.
    static func migrateLegacy(from legacy: URL, into store: OfflineStore) {
        let manager = FileManager.default
        let list = legacy.appendingPathComponent("sessions.json")
        if let data = try? Data(contentsOf: list) { store.write(data, to: Paths.sessions) }
        let messages = legacy.appendingPathComponent("messages", isDirectory: true)
        let files = (try? manager.contentsOfDirectory(at: messages, includingPropertiesForKeys: nil)) ?? []
        for file in files {
            guard let data = try? Data(contentsOf: file) else { continue }
            store.write(data, to: "\(Paths.messages)/\(file.lastPathComponent)")
        }
        try? manager.removeItem(at: legacy)
    }

    // MARK: Paths

    enum Paths {
        static let sessions = "sessions.json"
        static let codeProjects = "code-projects.json"
        static let messages = "messages"
        static let meta = "meta.json"
        static let outbox = "outbox.json"
        static let images = "images"
        /// Folders holding one subfolder per chat.
        static let perChatFolders = ["turns", "texts", "steps"]
        /// The first part of a picture's key: a workspace file, a chat's artifact.
        static let imageKinds = ["ws", "art"]

        static func transcript(_ sessionId: String) -> String { "messages/\(safeName(sessionId)).json" }
        static func turn(_ sessionId: String, _ turnId: String) -> String {
            "turns/\(safeName(sessionId))/\(safeName(turnId)).json"
        }
        static func text(_ sessionId: String, _ messageId: String) -> String {
            "texts/\(safeName(sessionId))/\(safeName(messageId)).txt"
        }
        static func stepBodies(_ sessionId: String, _ messageId: String) -> String {
            "steps/\(safeName(sessionId))/\(safeName(messageId)).json"
        }
        static func image(_ key: String) -> String { "images/\(safeName(key)).bin" }

        static func safeName(_ id: String) -> String {
            id.replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "_", options: .regularExpression)
        }
    }

    // MARK: Generic

    static func put<T: Encodable>(_ value: T, at path: String, in store: OfflineStore) {
        // Own encoder: this runs on a background queue while others serve the main actor.
        guard let data = try? JSONEncoder().encode(value) else { return }
        store.write(data, to: path)
    }

    static func get<T: Decodable>(_ type: T.Type, at path: String) -> T? {
        guard let data = store()?.read(path) else { return nil }
        return try? decoder.decode(type, from: data)
    }

    /// Writes in request order on the serial queue; the Mac is captured now, not when the write runs.
    static func enqueue(_ work: @escaping @Sendable (OfflineStore) -> Void) {
        guard let store = store() else { return }
        writeQueue.async { work(store) }
    }

    // MARK: Lists

    static func saveSessions(_ sessions: [SessionSummary]) {
        enqueue { put(sessions, at: Paths.sessions, in: $0) }
        markSynced()
    }

    static func loadSessions() -> [SessionSummary] {
        get([SessionSummary].self, at: Paths.sessions) ?? []
    }

    static func saveCodeProjects(_ reply: CachedCodeProjects) {
        enqueue { put(reply, at: Paths.codeProjects, in: $0) }
    }

    static func loadCodeProjects() -> CachedCodeProjects? {
        get(CachedCodeProjects.self, at: Paths.codeProjects)
    }

    // MARK: Transcripts

    static func saveMessages(_ messages: [ChatMessage], todos: [CompanionTodo]? = nil, for sessionId: String) {
        guard !sessionId.isEmpty, !messages.isEmpty, let store = store() else { return }
        put(CachedTranscript(messages: messages, todos: todos), at: Paths.transcript(sessionId), in: store)
    }

    static func saveInBackground(_ snapshot: ChatCacheSnapshot) {
        guard !snapshot.sessionId.isEmpty, !snapshot.messages.isEmpty else { return }
        enqueue { put(CachedTranscript(messages: snapshot.messages, todos: snapshot.todos),
                      at: Paths.transcript(snapshot.sessionId), in: $0) }
    }

    /// Blocks until the write (and every write queued before it) is done.
    static func saveAndWait(_ snapshot: ChatCacheSnapshot) {
        saveInBackground(snapshot)
        writeQueue.sync {}
    }

    static func loadTranscript(for sessionId: String) -> CachedTranscript? {
        guard let data = store()?.read(Paths.transcript(sessionId)) else { return nil }
        if let transcript = try? decoder.decode(CachedTranscript.self, from: data) { return transcript }
        // The previous build wrote a bare array.
        return (try? decoder.decode([ChatMessage].self, from: data)).map { CachedTranscript(messages: $0, todos: nil) }
    }

    static func loadMessages(for sessionId: String) -> [ChatMessage] {
        loadTranscript(for: sessionId)?.messages ?? []
    }

    static func hasTranscript(for sessionId: String) -> Bool {
        store()?.exists(Paths.transcript(sessionId)) == true
    }

    /// When the cached transcript was written: how fresh the phone's copy is. Reading it offline does not
    /// make it newer.
    static func transcriptAge(for sessionId: String) -> Date? {
        store()?.writtenAt(Paths.transcript(sessionId))
    }

    // MARK: Activity sheet data

    static func saveTurn(_ steps: [TurnStepSnapshot], sessionId: String, turnId: String) {
        enqueue { put(steps, at: Paths.turn(sessionId, turnId), in: $0) }
    }

    static func loadTurn(sessionId: String, turnId: String) -> [TurnStepSnapshot]? {
        get([TurnStepSnapshot].self, at: Paths.turn(sessionId, turnId))
    }

    static func saveFullText(_ text: String, sessionId: String, messageId: String) {
        enqueue { $0.write(Data(text.utf8), to: Paths.text(sessionId, messageId)) }
    }

    static func loadFullText(sessionId: String, messageId: String) -> String? {
        store()?.read(Paths.text(sessionId, messageId)).map { String(decoding: $0, as: UTF8.self) }
    }

    struct StepBodies: Codable, Equatable {
        var output: String?
        var failure: String?
    }

    static func saveStepBodies(_ bodies: StepBodies, sessionId: String, messageId: String) {
        enqueue { put(bodies, at: Paths.stepBodies(sessionId, messageId), in: $0) }
    }

    static func loadStepBodies(sessionId: String, messageId: String) -> StepBodies? {
        get(StepBodies.self, at: Paths.stepBodies(sessionId, messageId))
    }

    // MARK: Pictures

    static func saveImage(_ data: Data, key: String) {
        enqueue { $0.write(data, to: Paths.image(key)) }
    }

    static func loadImage(key: String) -> Data? { store()?.read(Paths.image(key)) }

    // MARK: Chats that left the list

    /// Removes the stored transcript, step data, long texts and pictures of the chats `sessionIds`. The
    /// outbox is no chat's file: a waiting message stays.
    static func remove(chats sessionIds: Set<String>) {
        guard !sessionIds.isEmpty else { return }
        enqueue { removeFiles(of: sessionIds, in: $0) }
    }

    private static func removeFiles(of sessionIds: Set<String>, in store: OfflineStore) {
        for id in sessionIds {
            store.remove(Paths.transcript(id))
            for folder in Paths.perChatFolders { store.remove("\(folder)/\(Paths.safeName(id))") }
        }
        // A picture's key is `<kind>|<chat>|<path>`.
        let prefixes = sessionIds.flatMap { id in Paths.imageKinds.map { Paths.safeName("\($0)|\(id)|") } }
        for name in store.names(in: Paths.images) where prefixes.contains(where: { name.hasPrefix($0) }) {
            store.remove("\(Paths.images)/\(name)")
        }
    }

    // MARK: Sync time

    private struct Meta: Codable { var lastSync: Date? }

    static func markSynced(_ date: Date = Date()) {
        enqueue { put(Meta(lastSync: date), at: Paths.meta, in: $0) }
    }

    static func lastSync() -> Date? {
        writeQueue.sync {}
        return get(Meta.self, at: Paths.meta)?.lastSync
    }

    // MARK: Purge

    /// Forgets everything of one Mac: its lists, transcripts, step data, pictures and queued sends.
    static func purge(host hostId: UUID) {
        writeQueue.sync { store(for: hostId).purge() }
    }

    /// Forgets everything of every Mac.
    static func purgeAll() {
        writeQueue.sync {
            try? FileManager.default.removeItem(at: baseDirectory)
            try? FileManager.default.removeItem(at: legacyDirectory)
        }
    }

    /// Waits for every queued write; tests read back after it.
    static func drain() { writeQueue.sync {} }
}

/// The Code row of the drawer as the phone last saw it.
struct CachedCodeProjects: Codable, Equatable {
    struct Row: Codable, Equatable {
        let projectId: String
        let name: String
    }
    var enabled: Bool
    var projects: [Row]
}
