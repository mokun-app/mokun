import XCTest
@testable import Mokun

/// The speaker notes pane of a deck page: the text on the wire, the write time a save names, the
/// pane's height bounds, and how the draft is saved, kept and rebuilt when the slide list is read again.
@MainActor
final class DeckNotesTests: XCTestCase {
    private let page = DesignActionTarget(sessionId: "chat-1", ref: "artifacts/deck.html")

    private func subject(_ slide: Int = 0, notes: String = "", page: DesignActionTarget? = nil) -> DeckNotesStore.Subject {
        DeckNotesStore.Subject(page: page ?? self.page, slide: slide, notes: notes)
    }

    private func makeStore(_ client: NotesClientFake, seen: Double? = 100) -> DeckNotesStore {
        let store = DeckNotesStore()
        store.client = client
        store.seenWriteTime = { seen }
        return store
    }

    private func waitFor(_ condition: () -> Bool) async throws {
        for _ in 0..<200 where !condition() { try await Task.sleep(for: .milliseconds(10)) }
    }

    func testLinesAreJoinedByNewlinesOnTheWire() {
        XCTAssertEqual(DeckNotesText.normalized("a\r\nb\rc\nd"), "a\nb\nc\nd")
        XCTAssertFalse(DeckNotesText.differs("a\r\nb", from: "a\nb"))
        XCTAssertTrue(DeckNotesText.differs("a", from: "a "))
    }

    func testASaveNamesTheNewerOfWhatWasSeenAndWhatItsOwnWritesReturned() {
        XCTAssertEqual(DeckNotesText.baseline(captured: 100, written: 120), 120)
        XCTAssertEqual(DeckNotesText.baseline(captured: 150, written: 120), 150)
        XCTAssertEqual(DeckNotesText.baseline(captured: nil, written: 120), 120)
        XCTAssertNil(DeckNotesText.baseline(captured: nil, written: nil))
    }

    func testThePaneHeightStaysBetweenTheMinimumAndAShareOfTheColumn() {
        XCTAssertEqual(DeckNotesMetrics.clamped(1, available: 800), DeckNotesMetrics.minimumHeight)
        XCTAssertEqual(DeckNotesMetrics.clamped(900, available: 800), 800 * DeckNotesMetrics.maximumShare)
        XCTAssertEqual(DeckNotesMetrics.clamped(120, available: 800), 120)
        // A column too short for the share still gets the minimum.
        XCTAssertEqual(DeckNotesMetrics.clamped(120, available: 40), DeckNotesMetrics.minimumHeight)
    }

    func testAnEditIsWrittenOnFlushWithTheWriteTimeSeen() async throws {
        let client = NotesClientFake()
        let store = makeStore(client)
        store.follow(subject(2, notes: "old"))
        store.edit("new\r\ntext")
        store.flush()
        try await waitFor { client.calls.count == 1 }
        XCTAssertEqual(client.calls.first?.slide, 2)
        XCTAssertEqual(client.calls.first?.notes, "new\ntext")
        XCTAssertEqual(client.calls.first?.expected, 100)
        XCTAssertEqual(client.calls.first?.ref, "artifacts/deck.html")
    }

    func testQuittingWritesNotesStillWaitingToSettle() async {
        let client = NotesClientFake()
        let store = makeStore(client)
        store.follow(subject(notes: "old"))
        store.edit("typed just before quitting")

        XCTAssertTrue(DesignEditStore.anyPending, "the quit has to wait for these notes")
        await DesignEditStore.flushAll()

        XCTAssertEqual(client.calls.map(\.notes), ["typed just before quitting"])
        XCTAssertFalse(store.owesWrite)
    }

    func testNothingIsWrittenForAnUnchangedDraft() async throws {
        let client = NotesClientFake()
        let store = makeStore(client)
        store.follow(subject(notes: "same"))
        store.edit("changed")
        store.edit("same")
        store.flush()
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertTrue(client.calls.isEmpty)
    }

    func testChangingTheSlideWritesTheTypedNotesFirst() async throws {
        let client = NotesClientFake()
        let store = makeStore(client)
        store.follow(subject(0, notes: ""))
        store.edit("first slide")
        store.follow(subject(1, notes: "second"))
        try await waitFor { client.calls.count == 1 }
        XCTAssertEqual(client.calls.first?.slide, 0)
        XCTAssertEqual(store.draft, "second")
    }

    func testAReadWhileTypingKeepsTheDraftAndAnIdleOneAdoptsTheFile() {
        let client = NotesClientFake()
        let store = makeStore(client)
        store.follow(subject(notes: "a"))
        store.follow(subject(notes: "b"))
        XCTAssertEqual(store.draft, "b")
        store.edit("typing")
        store.follow(subject(notes: "c"))
        XCTAssertEqual(store.draft, "typing")
        XCTAssertTrue(client.calls.isEmpty)
    }

    func testAWriteQueuedBehindAnotherNamesTheWriteTimeTheFirstReturned() async throws {
        let client = NotesClientFake()
        client.answers = [200, 300]
        let store = makeStore(client)
        store.follow(subject(0))
        store.edit("one")
        store.flush()
        store.follow(subject(1))
        store.edit("two")
        store.flush()
        try await waitFor { client.calls.count == 2 }
        XCTAssertEqual(client.calls.map(\.expected), [100, 200])
    }

    func testAStaleAnswerKeepsTheTextAndAsksForAnotherRead() async throws {
        let client = NotesClientFake()
        client.failure = DesignFailure(["code": "stale", "error": "changed"], fallback: "")
        let store = makeStore(client)
        var stalePage: DesignActionTarget?
        store.onStale = { stalePage = $0 }
        store.follow(subject(notes: "old"))
        store.edit("mine")
        store.flush()
        try await waitFor { stalePage != nil }
        XCTAssertEqual(stalePage, page)
        XCTAssertEqual(store.draft, "mine")
        XCTAssertNotNil(store.error)
        // The read that follows brings the file's notes; the text the user typed stays.
        store.follow(subject(notes: "someone else's"))
        XCTAssertEqual(store.draft, "mine")
    }

    func testAStaleWriteIsRetriedOnceAfterTheReReadAndClearsTheNotice() async throws {
        let client = NotesClientFake()
        client.failures = [DesignFailure(["code": "stale"], fallback: "")]
        var stamp = 100.0
        let store = makeStore(client)
        store.seenWriteTime = { stamp }
        var asked = false
        store.onStale = { _ in asked = true }
        store.follow(subject(notes: "old"))
        store.edit("mine")
        store.flush()
        try await waitFor { asked }
        stamp = 250
        store.retryAfterReread(subject(notes: "someone else's"))
        try await waitFor { client.calls.count == 2 }
        XCTAssertEqual(client.calls.last?.notes, "mine")
        XCTAssertEqual(client.calls.last?.expected, 250)
        try await waitFor { store.error == nil }
        XCTAssertNil(store.error)
    }

    func testASecondStaleInARowLeavesTheNoticeWithoutAnotherRetry() async throws {
        let client = NotesClientFake()
        client.failure = DesignFailure(["code": "stale"], fallback: "")
        let store = makeStore(client)
        var asks = 0
        store.onStale = { _ in asks += 1 }
        store.follow(subject(notes: "old"))
        store.edit("mine")
        store.flush()
        try await waitFor { asks == 1 }
        store.retryAfterReread(subject(notes: "old"))
        try await waitFor { client.calls.count == 2 }
        try await Task.sleep(for: .milliseconds(50))
        store.retryAfterReread(subject(notes: "old"))
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(client.calls.count, 2)
        XCTAssertEqual(asks, 1)
        XCTAssertNotNil(store.error)
    }

    func testNoRetryWhenTheReReadAlreadyHoldsTheDraft() async throws {
        let client = NotesClientFake()
        client.failures = [DesignFailure(["code": "stale"], fallback: "")]
        let store = makeStore(client)
        var asked = false
        store.onStale = { _ in asked = true }
        store.follow(subject(notes: "old"))
        store.edit("mine")
        store.flush()
        try await waitFor { asked }
        store.retryAfterReread(subject(notes: "mine"))
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(client.calls.count, 1)
    }

    func testAnotherFailureShowsTheRuntimesWords() async throws {
        let client = NotesClientFake()
        client.failure = DesignFailure(["error": "disk full"], fallback: "")
        let store = makeStore(client)
        store.follow(subject(notes: ""))
        store.edit("x")
        store.flush()
        try await waitFor { store.error != nil }
        XCTAssertEqual(store.error, "disk full")
    }

    func testAWrittenNoteIsReported() async throws {
        let client = NotesClientFake()
        let store = makeStore(client)
        var written: DeckNotesStore.Written?
        store.onWritten = { written = $0 }
        store.follow(subject(3, notes: ""))
        store.edit("done")
        store.flush()
        try await waitFor { written != nil }
        XCTAssertEqual(written, DeckNotesStore.Written(page: page, slide: 3, notes: "done", modifiedAtMs: 200))
    }

    func testTheStripTakesAWrittenNoteIntoItsSlides() {
        let strip = DesignDeckStrip()
        XCTAssertNoThrow(strip.noteWritten("x", slide: 0, on: page))
        XCTAssertTrue(strip.slides.isEmpty)
    }
}

@MainActor
private final class NotesClientFake: DesignRefineClient {
    struct Call { let ref: String; let slide: Int?; let notes: String?; let expected: Double? }
    private(set) var calls: [Call] = []
    var answers: [Double] = [200]
    var failure: DesignFailure?
    /// Failures for the first calls only; later calls succeed.
    var failures: [DesignFailure] = []

    func editDesignPage(
        ref: String, edit: DesignEditRequest, preview: Bool, expectedModifiedAtMs: Double?, sessionId: String
    ) async throws -> DesignEditAnswer {
        let wire = edit.wireValue
        calls.append(Call(ref: ref, slide: wire["slide"] as? Int, notes: wire["notes"] as? String, expected: expectedModifiedAtMs))
        if !failures.isEmpty { throw failures.removeFirst() }
        if let failure { throw failure }
        let stamp = answers.isEmpty ? nil : answers.removeFirst()
        return DesignEditAnswer(css: nil, attributes: nil, modifiedAtMs: stamp)
    }
}
