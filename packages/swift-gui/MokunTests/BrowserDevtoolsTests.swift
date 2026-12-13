import XCTest
@testable import Mokun

/// The DevTools drawer: what the runtime's answer decodes to, when the log is
/// re-read and which row "attach error" sends.
@MainActor
final class BrowserDevtoolsTests: XCTestCase {
    private typealias Key = BrowserDevtoolsStore.ReadKey

    private func consoleRow(_ seq: Int, level: String, text: String = "x") -> BrowserDevtoolsConsoleRow {
        BrowserDevtoolsConsoleRow(seq: seq, kind: "console", level: level, text: text, at: 1)
    }

    private func networkRow(_ seq: Int, status: Int? = nil, ok: Bool? = nil, failed: String? = nil) -> BrowserDevtoolsNetworkRow {
        BrowserDevtoolsNetworkRow(seq: seq, method: "GET", url: "http://localhost:5173/api/a", at: 1, status: status, ok: ok, failed: failed)
    }

    // MARK: Decoding

    func testTheContentAnswerDecodesRowsAndCounts() {
        let raw: [String: Any] = [
            "success": true, "tabId": "t1", "cursor": "c9",
            "console": [
                "rows": [["seq": 3, "kind": "exception", "level": "error", "text": "boom", "at": 10.5, "url": "http://localhost:5173/src/api.ts", "line": 42]],
                "counts": ["error": 1, "warning": 0, "info": 2, "debug": 0, "total": 3], "omitted": 0,
            ],
            "network": [
                "rows": [["seq": 1, "method": "POST", "url": "http://localhost:5173/api/session", "at": 9, "status": 401, "ok": false, "durationMs": 120]],
                "counts": ["total": 14, "failed": 1, "pending": 0], "omitted": 2,
            ],
        ]
        guard case .content(let tabId, let cursor, let console, let network) = BrowserDevtoolsOutcome.parse(raw) else {
            return XCTFail("expected content")
        }
        XCTAssertEqual(tabId, "t1")
        XCTAssertEqual(cursor, "c9")
        XCTAssertEqual(console.rows.first?.source, "api.ts:42")
        XCTAssertEqual(console.counts.error, 1)
        XCTAssertEqual(network.rows.first?.isFailure, true)
        XCTAssertEqual(network.counts.total, 14)
        XCTAssertEqual(network.omitted, 2)
    }

    func testAnUnchangedAnswerCarriesOnlyTheCursor() {
        let outcome = BrowserDevtoolsOutcome.parse(["success": true, "unchanged": true, "tabId": "t1", "cursor": "c9"])
        XCTAssertEqual(outcome, .unchanged(tabId: "t1", cursor: "c9"))
    }

    func testARefusalKeepsItsReason() {
        XCTAssertEqual(BrowserDevtoolsOutcome.parse(["success": false, "error": "No page"]), .failed("No page"))
    }

    func testAPendingRequestHasNoStatusYet() {
        XCTAssertTrue(networkRow(1).isPending)
        XCTAssertFalse(networkRow(1, status: 200, ok: true).isPending)
        XCTAssertTrue(networkRow(1, failed: "net::ERR_FAILED").isFailure)
    }

    // MARK: Refresh decision

    func testAnOpenDrawerReadsOnlyWhenTheKeyChanged() {
        let key = Key(sessionId: "s", tabId: "t1", revision: 4)
        XCTAssertFalse(BrowserDevtoolsStore.shouldRead(isOpen: false, last: nil, now: key))
        XCTAssertTrue(BrowserDevtoolsStore.shouldRead(isOpen: true, last: nil, now: key))
        XCTAssertFalse(BrowserDevtoolsStore.shouldRead(isOpen: true, last: key, now: key))
        XCTAssertTrue(BrowserDevtoolsStore.shouldRead(isOpen: true, last: key, now: Key(sessionId: "s", tabId: "t1", revision: 5)))
        XCTAssertTrue(BrowserDevtoolsStore.shouldRead(isOpen: true, last: key, now: Key(sessionId: "s", tabId: "t2", revision: 4)))
        XCTAssertFalse(BrowserDevtoolsStore.shouldRead(isOpen: true, last: key, now: nil))
    }

    func testTheCursorOnlyTravelsWithItsTab() {
        let last = Key(sessionId: "s", tabId: "t1", revision: 4)
        XCTAssertEqual(BrowserDevtoolsStore.cursorToSend(last: last, now: Key(sessionId: "s", tabId: "t1", revision: 5), cursor: "c"), "c")
        XCTAssertNil(BrowserDevtoolsStore.cursorToSend(last: last, now: Key(sessionId: "s", tabId: "t2", revision: 5), cursor: "c"))
        XCTAssertNil(BrowserDevtoolsStore.cursorToSend(last: last, now: Key(sessionId: "other", tabId: "t1", revision: 5), cursor: "c"))
        XCTAssertNil(BrowserDevtoolsStore.cursorToSend(last: nil, now: last, cursor: "c"))
    }

    func testTheStoreReadsOnOpenPassesTheCursorBackAndKeepsRowsWhenUnchanged() async {
        let client = RecordingDevtoolsClient()
        let store = BrowserDevtoolsStore()
        store.client = client
        let key = Key(sessionId: "s", tabId: "t1", revision: 1)
        client.answers = [.content(tabId: "t1", cursor: "c1", console: .init(rows: [consoleRow(1, level: "error")]), network: .init())]
        store.sync(key)
        XCTAssertEqual(client.reads.count, 0, "a shut drawer does not read")
        store.setOpen(true)
        await settle(until: { !store.console.rows.isEmpty })
        XCTAssertEqual(store.console.rows.map(\.seq), [1])
        XCTAssertEqual(store.loadedTabId, "t1")

        client.answers = [.unchanged(tabId: "t1", cursor: "c1")]
        store.sync(Key(sessionId: "s", tabId: "t1", revision: 2))
        await settle(until: { client.reads.count == 2 })
        XCTAssertEqual(client.reads.last?.cursor, "c1")
        XCTAssertEqual(store.console.rows.map(\.seq), [1])
    }

    func testANetworkRowThatFilledInReplacesTheOldOne() async {
        let client = RecordingDevtoolsClient()
        let store = BrowserDevtoolsStore()
        store.client = client
        client.answers = [.content(tabId: "t1", cursor: "c1", console: .init(), network: .init(rows: [networkRow(1)]))]
        store.sync(Key(sessionId: "s", tabId: "t1", revision: 1))
        store.setOpen(true)
        await settle(until: { store.network.rows.count == 1 })
        XCTAssertTrue(store.network.rows[0].isPending)
        client.answers = [.content(tabId: "t1", cursor: "c2", console: .init(), network: .init(rows: [networkRow(1, status: 500, ok: false)]))]
        store.sync(Key(sessionId: "s", tabId: "t1", revision: 2))
        await settle(until: { store.network.rows.first?.status == 500 })
        XCTAssertEqual(store.network.rows.count, 1)
    }

    // MARK: Attach error

    func testTheNewestConsoleErrorWinsOverAFailedRequest() {
        let console = BrowserDevtoolsConsole(rows: [consoleRow(1, level: "error"), consoleRow(2, level: "warning"), consoleRow(3, level: "error"), consoleRow(4, level: "info")])
        let network = BrowserDevtoolsNetwork(rows: [networkRow(7, status: 500, ok: false)])
        XCTAssertEqual(BrowserDevtoolsFormat.newestError(console: console, network: network), .init(list: .console, seq: 3))
    }

    func testAFailedRequestIsTheErrorWhenTheConsoleHasNone() {
        let console = BrowserDevtoolsConsole(rows: [consoleRow(1, level: "warning")])
        let network = BrowserDevtoolsNetwork(rows: [networkRow(5, failed: "net::ERR"), networkRow(6, status: 200, ok: true)])
        XCTAssertEqual(BrowserDevtoolsFormat.newestError(console: console, network: network), .init(list: .network, seq: 5))
        XCTAssertNil(BrowserDevtoolsFormat.newestError(console: .init(), network: .init(rows: [networkRow(6, status: 200, ok: true)])))
    }

    func testRequestFactsAreShortened() {
        XCTAssertEqual(BrowserDevtoolsFormat.requestPath("http://localhost:5173/api/session?x=1"), "/api/session")
        XCTAssertEqual(BrowserDevtoolsFormat.duration(ms: 120), "120 ms")
        XCTAssertEqual(BrowserDevtoolsFormat.duration(ms: 2_500), "2.5 s")
    }

    func testTheDevtoolsChordIsCommandOptionI() {
        let shortcut = BrowserPaneShortcuts.shortcut(charactersIgnoringModifiers: "i", modifiers: [.command, .option])
        XCTAssertEqual(shortcut, .toggleDevtools)
        XCTAssertNil(BrowserPaneShortcuts.shortcut(charactersIgnoringModifiers: "i", modifiers: [.command]))
        XCTAssertNil(BrowserPaneShortcuts.shortcut(charactersIgnoringModifiers: "k", modifiers: [.command, .option]))
    }

    private func settle(until condition: () -> Bool) async {
        for _ in 0..<200 where !condition() { try? await Task.sleep(for: .milliseconds(10)) }
    }
}

@MainActor
private final class RecordingDevtoolsClient: BrowserDevtoolsClient {
    var answers: [BrowserDevtoolsOutcome] = []
    private(set) var reads: [(tabId: String?, cursor: String?)] = []

    func browserPaneDevtools(tabId: String?, cursor: String?, sessionId: String?) async -> BrowserDevtoolsOutcome {
        reads.append((tabId, cursor))
        return answers.first ?? .failed("none")
    }

    func browserPanePickRow(_ row: BrowserDevtoolsRowRef, tabId: String?, sessionId: String?) async -> AttachActionOutcome {
        .rejected(code: nil, reason: "n/a")
    }
}
