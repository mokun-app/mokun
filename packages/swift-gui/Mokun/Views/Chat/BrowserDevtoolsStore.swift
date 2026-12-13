import Foundation
import Observation

/// One console row of the DevTools drawer (`browserPaneDevtools`).
struct BrowserDevtoolsConsoleRow: Codable, Hashable, Sendable, Identifiable {
    let seq: Int
    /// `console` / `log` / `exception`.
    let kind: String
    /// `error` / `warning` / `info` / `debug`.
    let level: String
    let text: String
    let at: Double
    var url: String? = nil
    var line: Int? = nil
    var frame: String? = nil

    var id: Int { seq }

    /// "api.ts:42": the file's last path part and the line, when the row has a source.
    var source: String? {
        guard let url, !url.isEmpty else { return nil }
        let name = BrowserDevtoolsFormat.lastPathPart(url)
        return line.map { "\(name):\($0)" } ?? name
    }
}

/// One network row; status and duration arrive after the row first shows.
struct BrowserDevtoolsNetworkRow: Codable, Hashable, Sendable, Identifiable {
    let seq: Int
    let method: String
    let url: String
    let at: Double
    var type: String? = nil
    var status: Int? = nil
    var ok: Bool? = nil
    var mimeType: String? = nil
    var durationMs: Double? = nil
    var failed: String? = nil
    var frame: String? = nil

    var id: Int { seq }
    var isFailure: Bool { failed != nil || ok == false }
    var isPending: Bool { status == nil && failed == nil }
}

struct BrowserDevtoolsConsoleCounts: Codable, Hashable, Sendable {
    var error = 0
    var warning = 0
    var info = 0
    var debug = 0
    var total = 0
}

struct BrowserDevtoolsNetworkCounts: Codable, Hashable, Sendable {
    var total = 0
    var failed = 0
    var pending = 0
}

struct BrowserDevtoolsConsole: Codable, Hashable, Sendable {
    var rows: [BrowserDevtoolsConsoleRow] = []
    var counts = BrowserDevtoolsConsoleCounts()
    var omitted = 0
}

struct BrowserDevtoolsNetwork: Codable, Hashable, Sendable {
    var rows: [BrowserDevtoolsNetworkRow] = []
    var counts = BrowserDevtoolsNetworkCounts()
    var omitted = 0
}

/// A row the user can send to the chat (`browserPanePick` `row`).
struct BrowserDevtoolsRowRef: Hashable, Sendable {
    enum List: String, Hashable, Sendable { case console, network }
    let list: List
    let seq: Int
}

/// The answer of `browserPaneDevtools`.
enum BrowserDevtoolsOutcome: Equatable, Sendable {
    /// The log still matches the cursor that was sent.
    case unchanged(tabId: String, cursor: String)
    case content(tabId: String, cursor: String, console: BrowserDevtoolsConsole, network: BrowserDevtoolsNetwork)
    case failed(String)

    private struct Wire: Decodable {
        let success: Bool
        var unchanged: Bool?
        var tabId: String?
        var cursor: String?
        var console: BrowserDevtoolsConsole?
        var network: BrowserDevtoolsNetwork?
        var error: String?
    }

    static func parse(_ raw: Any?) -> BrowserDevtoolsOutcome {
        guard let raw, let wire = BrowserWireDecoding.decode(Wire.self, from: raw) else {
            return .failed(String(localized: "The runtime is not connected."))
        }
        guard wire.success, let tabId = wire.tabId, let cursor = wire.cursor else {
            return .failed(wire.error ?? String(localized: "The runtime is not connected."))
        }
        if wire.unchanged == true { return .unchanged(tabId: tabId, cursor: cursor) }
        return .content(tabId: tabId, cursor: cursor, console: wire.console ?? .init(), network: wire.network ?? .init())
    }
}

enum BrowserDevtoolsFormat {
    static func lastPathPart(_ address: String) -> String {
        let path = URL(string: address)?.path ?? address
        let part = path.split(separator: "/").last.map(String.init) ?? ""
        return part.isEmpty ? (URL(string: address)?.host ?? address) : part
    }

    /// "/api/session" for an address; the whole address when it has no path.
    static func requestPath(_ address: String) -> String {
        guard let url = URL(string: address), !url.path.isEmpty else { return address }
        return url.path
    }

    static func duration(ms: Double) -> String {
        ms < 1_000 ? "\(Int(ms.rounded())) ms" : String(format: "%.1f s", ms / 1_000)
    }

    /// The newest row worth sending: a console error, else a failed request.
    static func newestError(console: BrowserDevtoolsConsole, network: BrowserDevtoolsNetwork) -> BrowserDevtoolsRowRef? {
        if let row = console.rows.last(where: { $0.level == "error" }) { return .init(list: .console, seq: row.seq) }
        if let row = network.rows.last(where: \.isFailure) { return .init(list: .network, seq: row.seq) }
        return nil
    }
}

/// The DevTools drawer's data: the active tab's console and network log. The
/// runtime owns the log; this store re-reads it when the pane state's
/// `logRevision` or the active tab changes while the drawer is open, and
/// passes the last cursor back so an unchanged log costs nothing. Network rows
/// fill in after they first appear, so every read replaces both lists.
@MainActor
@Observable
final class BrowserDevtoolsStore {
    /// What a read was for: the chat, the active tab and the log's revision.
    struct ReadKey: Equatable, Sendable {
        let sessionId: String?
        let tabId: String?
        let revision: Int
    }

    private(set) var isOpen = false
    var list: BrowserDevtoolsRowRef.List = .console
    private(set) var console = BrowserDevtoolsConsole()
    private(set) var network = BrowserDevtoolsNetwork()
    /// The tab the rows belong to (the runtime's answer).
    private(set) var loadedTabId: String?
    private(set) var error: String?

    @ObservationIgnored weak var client: BrowserDevtoolsClient?
    @ObservationIgnored private var lastKey: ReadKey?
    @ObservationIgnored private var cursor: String?
    @ObservationIgnored private var readTask: Task<Void, Never>?
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var wantedKey: ReadKey?

    var newestError: BrowserDevtoolsRowRef? {
        BrowserDevtoolsFormat.newestError(console: console, network: network)
    }

    nonisolated static func shouldRead(isOpen: Bool, last: ReadKey?, now: ReadKey?) -> Bool {
        isOpen && now != nil && last != now
    }

    /// A cursor only fits the tab it came from.
    nonisolated static func cursorToSend(last: ReadKey?, now: ReadKey, cursor: String?) -> String? {
        guard let last, last.sessionId == now.sessionId, last.tabId == now.tabId else { return nil }
        return cursor
    }

    func toggle() { setOpen(!isOpen) }

    func setOpen(_ open: Bool) {
        guard open != isOpen else { return }
        isOpen = open
        if open {
            // Rows may have changed while the drawer was shut; the cursor keeps an unchanged log cheap.
            read()
        } else {
            readTask?.cancel()
            generation += 1
        }
    }

    /// Called when the pane state's log revision or the active tab may have changed.
    func sync(_ key: ReadKey?) {
        wantedKey = key
        guard Self.shouldRead(isOpen: isOpen, last: lastKey, now: key) else { return }
        read()
    }

    /// A chat switch or a closed page drops the log.
    func reset() {
        readTask?.cancel()
        generation += 1
        lastKey = nil
        cursor = nil
        loadedTabId = nil
        console = .init()
        network = .init()
        error = nil
    }

    func cancelPendingWork() {
        readTask?.cancel()
        generation += 1
    }

    private func read() {
        guard let key = wantedKey, let client else { return }
        readTask?.cancel()
        generation += 1
        let mine = generation
        let sent = Self.cursorToSend(last: lastKey, now: key, cursor: cursor)
        readTask = Task { [weak self] in
            let outcome = await client.browserPaneDevtools(tabId: key.tabId, cursor: sent, sessionId: key.sessionId)
            guard let self, !Task.isCancelled, mine == self.generation else { return }
            self.apply(outcome, key: key)
        }
    }

    private func apply(_ outcome: BrowserDevtoolsOutcome, key: ReadKey) {
        switch outcome {
        case .unchanged(let tabId, let cursor):
            adopt(key: key, tabId: tabId, cursor: cursor)
        case .content(let tabId, let cursor, let console, let network):
            if self.console != console { self.console = console }
            if self.network != network { self.network = network }
            adopt(key: key, tabId: tabId, cursor: cursor)
        case .failed(let reason):
            error = reason
        }
    }

    private func adopt(key: ReadKey, tabId: String, cursor: String) {
        lastKey = key
        self.cursor = cursor
        loadedTabId = tabId
        error = nil
        // A newer revision may have arrived while this read was in flight.
        if let wantedKey, Self.shouldRead(isOpen: isOpen, last: lastKey, now: wantedKey) { read() }
    }
}

/// `MokunAPIService` conforms; tests substitute a recorder.
@MainActor
protocol BrowserDevtoolsClient: AnyObject {
    func browserPaneDevtools(tabId: String?, cursor: String?, sessionId: String?) async -> BrowserDevtoolsOutcome
    /// Sends one row as a chip admitted like an element pick.
    func browserPanePickRow(_ row: BrowserDevtoolsRowRef, tabId: String?, sessionId: String?) async -> AttachActionOutcome
}
