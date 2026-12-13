import MokunGUIKit
import XCTest
@testable import Mokun

@MainActor
private final class FakeChatFilesProvider: ChatFilesProviding {
    struct Pending {
        let sessionId: String
        let continuation: CheckedContinuation<ChatFilesListing, Error>
    }

    var pending: [Pending] = []
    var listCalls: [String] = []
    var kept: [(sessionId: String, path: String)] = []
    var removed: [(sessionId: String, path: String)] = []
    var actionError: Error?

    func listChatFiles(sessionId: String) async throws -> ChatFilesListing {
        listCalls.append(sessionId)
        return try await withCheckedThrowingContinuation { continuation in
            pending.append(Pending(sessionId: sessionId, continuation: continuation))
        }
    }

    func keepChatFile(sessionId: String, path: String) async throws -> ChatFileKeep {
        if let actionError { throw actionError }
        kept.append((sessionId, path))
        return ChatFileKeep(path: "library/report/index.html", absolutePath: "/p/library/report/index.html", oldPath: path)
    }

    func removeChatLibraryEntry(sessionId: String, path: String) async throws {
        if let actionError { throw actionError }
        removed.append((sessionId, path))
    }

    /// Answers the `index`-th request (in call order).
    func respond(at index: Int, with paths: [String]) {
        let request = pending[index]
        request.continuation.resume(returning: ChatFilesStoreTests.listing(request.sessionId, paths: paths))
    }
}

@MainActor
final class ChatFilesStoreTests: XCTestCase {
    nonisolated static func listing(_ sessionId: String, paths: [String]) -> ChatFilesListing {
        ChatFilesListing(
            sessionId: sessionId,
            sessionRoot: "/p/chats/\(sessionId)",
            libraryRoot: "/p/library",
            entries: paths.map {
                ChatFileEntry(path: $0, area: $0.hasPrefix("library/") ? .library : .session, absolutePath: "/p/chats/\(sessionId)/\($0)", size: 1, modifiedAt: 1)
            }
        )
    }

    private func trigger(_ sessionId: String?, messages: Int = 0, revision: Int = 0) -> ChatFilesStore.Trigger {
        ChatFilesStore.Trigger(sessionId: sessionId, projectRoot: "/p", messageCount: messages, filesRevision: revision, isConnected: true)
    }

    // MARK: - Wire decode

    func testListingDecodesTheRuntimeFixture() throws {
        let listing = try PreviewFixtures.decodeChatFilesListing()
        XCTAssertEqual(listing.sessionId, "session_preview")
        XCTAssertTrue(listing.sessionRoot.hasSuffix("/Demo/chats/session_preview"))
        XCTAssertTrue(listing.libraryRoot.hasSuffix("/Demo/library"))
        XCTAssertEqual(listing.entries.map(\.path), [
            "artifacts/weather/index.html",
            "library/budget/budget.xlsx",
            "skill_output/deck.pptx",
            "uploads/report.pdf"
        ])
        XCTAssertEqual(listing.entries.map(\.area), [.session, .library, .session, .session])
        XCTAssertEqual(listing.entries.map(\.promoted), [true, false, false, false])
        XCTAssertEqual(listing.entries[1].sourceSessionId, "session_other")
        XCTAssertEqual(listing.entries[0].size, 18234)
        XCTAssertEqual(listing.entries[0].modifiedAt, 1_790_000_300_000.5)
    }

    func testListingDecodeSurfacesTheRuntimeErrorAndDropsMalformedEntries() throws {
        XCTAssertThrowsError(try ChatFilesListing.decode(["success": false, "error": "Unknown session"], sessionId: "s")) { error in
            guard case APIError.serverError(let message) = error else { return XCTFail("\(error)") }
            XCTAssertEqual(message, "Unknown session")
        }
        let listing = try ChatFilesListing.decode(
            [
                "success": true,
                "sessionRoot": "/p/chats/s",
                "libraryRoot": "/p/library",
                "entries": [
                    ["path": "artifacts/a.html", "area": "session", "absolutePath": "/p/chats/s/artifacts/a.html", "size": 3, "modifiedAt": 5],
                    ["path": "artifacts/b.html", "area": "elsewhere", "absolutePath": "/x"],
                    ["area": "session", "absolutePath": "/p/chats/s/artifacts/c.html"]
                ]
            ],
            sessionId: "s"
        )
        XCTAssertEqual(listing.entries.map(\.path), ["artifacts/a.html"])
        XCTAssertFalse(listing.entries[0].promoted)
    }

    func testKeepResultDecode() throws {
        let keep = try ChatFileKeep.decode([
            "success": true, "path": "library/r/index.html", "absolutePath": "/p/library/r/index.html",
            "oldPath": "artifacts/r/index.html", "updated": false
        ])
        XCTAssertEqual(keep, ChatFileKeep(path: "library/r/index.html", absolutePath: "/p/library/r/index.html", oldPath: "artifacts/r/index.html"))
        XCTAssertThrowsError(try ChatFileKeep.decode(["success": false, "error": "Only files under artifacts/"]))
    }

    func testKeptFromAndTheMergeResultDecode() throws {
        let listing = try ChatFilesListing.decode(
            [
                "success": true, "sessionRoot": "/p/chats/s", "libraryRoot": "/p/library",
                "entries": [
                    ["path": "library/r/index.html", "area": "library", "absolutePath": "/p/library/r/index.html",
                     "promoted": true, "sourceSessionId": "s", "keptFrom": "artifacts/r/index.html"]
                ]
            ],
            sessionId: "s"
        )
        XCTAssertEqual(listing.entries.first?.keptFrom, "artifacts/r/index.html")
        XCTAssertEqual(listing.entries.first?.isKept, true)
        XCTAssertEqual(listing.keptRedirects, ["/p/chats/s/artifacts/r/index.html": "/p/library/r/index.html"])

        let merge = try ChatLibraryMerge.decode([
            "success": true, "merged": 2,
            "differing": [["sessionId": "s", "unit": "artifacts/x", "libraryRef": "library/x"]]
        ])
        XCTAssertEqual(merge, ChatLibraryMerge(merged: 2, differing: 1))
        XCTAssertThrowsError(try ChatLibraryMerge.decode(["success": false, "error": "A chat is generating"]))
    }

    // MARK: - Transcript path ↔ ref

    func testRootsMapTranscriptPathsOntoTheSessionFolderAndLibrary() {
        let roots = ChatFileRoots(projectRoot: "/p", sessionId: "s1")
        XCTAssertEqual(roots.sessionRoot, "/p/chats/s1")
        XCTAssertEqual(roots.absolutePath("artifacts/weather/index.html"), "/p/chats/s1/artifacts/weather/index.html")
        XCTAssertEqual(roots.absolutePath("skill_output/deck.html"), "/p/chats/s1/skill_output/deck.html")
        XCTAssertEqual(roots.absolutePath("library/budget/b.xlsx"), "/p/library/budget/b.xlsx")
        XCTAssertEqual(roots.absolutePath("notes.md"), "/p/chats/s1/notes.md")
        XCTAssertNil(roots.absolutePath("artifacts/../../../etc/passwd"))

        XCTAssertEqual(roots.ref(forAbsolutePath: "/p/chats/s1/artifacts/weather/index.html"), "artifacts/weather/index.html")
        XCTAssertEqual(roots.ref(forAbsolutePath: "/p/chats/s1/uploads/report.pdf"), "uploads/report.pdf")
        XCTAssertEqual(roots.ref(forAbsolutePath: "/p/library/budget/b.xlsx"), "library/budget/b.xlsx")
        XCTAssertNil(roots.ref(forAbsolutePath: "/p/chats/s1/notes.md"))
        XCTAssertNil(roots.ref(forAbsolutePath: "/p/chats/other/artifacts/a.html"))
        // The project-level leftover roots are no longer this chat's.
        XCTAssertNil(roots.ref(forAbsolutePath: "/p/artifacts/a.html"))
        XCTAssertNil(roots.ref(forAbsolutePath: "/p/uploads/slug/a.pdf"))
    }

    func testRootsFromTheListingWin() {
        let roots = ChatFileRoots(listing: Self.listing("s2", paths: []), projectRoot: "/p")
        XCTAssertEqual(roots.sessionRoot, "/p/chats/s2")
        XCTAssertEqual(roots.libraryRoot, "/p/library")
    }

    // MARK: - Stale responses

    func testALateListingForThePreviousSessionNeverLands() async {
        let provider = FakeChatFilesProvider()
        let store = ChatFilesStore(debounce: .zero)
        store.update(trigger("A"), provider: provider)
        await waitUntil { provider.pending.count == 1 }
        store.update(trigger("B"), provider: provider)
        await waitUntil { provider.pending.count == 2 }
        XCTAssertEqual(provider.listCalls, ["A", "B"])

        provider.respond(at: 1, with: ["artifacts/b.html"])
        await waitUntil { store.listing?.sessionId == "B" }
        provider.respond(at: 0, with: ["artifacts/a.html"])
        for _ in 0..<10 { await Task.yield() }

        XCTAssertEqual(store.listing?.sessionId, "B")
        XCTAssertEqual(store.listing(for: "B")?.entries.map(\.path), ["artifacts/b.html"])
        XCTAssertNil(store.listing(for: "A"))
        XCTAssertFalse(store.hasListing(for: "A"))
    }

    func testASupersededReloadOfTheSameSessionIsDropped() async {
        let provider = FakeChatFilesProvider()
        let store = ChatFilesStore(debounce: .zero)
        store.update(trigger("A", messages: 1), provider: provider)
        await waitUntil { provider.pending.count == 1 }
        store.update(trigger("A", messages: 2), provider: provider)
        await waitUntil { provider.pending.count == 2 }

        provider.respond(at: 1, with: ["artifacts/new.html"])
        await waitUntil { store.listing != nil }
        provider.respond(at: 0, with: [])
        for _ in 0..<10 { await Task.yield() }
        XCTAssertEqual(store.listing(for: "A")?.entries.map(\.path), ["artifacts/new.html"])
    }

    func testAnUnchangedTriggerDoesNotRelist() async {
        let provider = FakeChatFilesProvider()
        let store = ChatFilesStore(debounce: .zero)
        store.update(trigger("A"), provider: provider)
        store.update(trigger("A"), provider: provider)
        await waitUntil { provider.pending.count == 1 }
        for _ in 0..<10 { await Task.yield() }
        XCTAssertEqual(provider.listCalls, ["A"])
        provider.respond(at: 0, with: [])
    }

    // MARK: - Keep and delete

    func testKeepSendsTheRefAndRelists() async {
        let provider = FakeChatFilesProvider()
        let store = ChatFilesStore(debounce: .zero)
        store.update(trigger("A"), provider: provider)
        await waitUntil { provider.pending.count == 1 }
        provider.respond(at: 0, with: [])

        let artifact = InspectorArtifact(id: "/p/chats/A/artifacts/report/index.html", path: "/p/chats/A/artifacts/report/index.html", source: "tool", origin: .generated, ref: "artifacts/report/index.html")
        let error = await store.keep(artifact, sessionId: "A")
        XCTAssertNil(error)
        XCTAssertEqual(provider.kept.map(\.path), ["artifacts/report/index.html"])
        XCTAssertEqual(provider.kept.map(\.sessionId), ["A"])
        XCTAssertEqual(store.lastKeep?.absolutePath, "/p/library/report/index.html")
        await waitUntil { provider.listCalls.count == 2 }
        XCTAssertEqual(provider.listCalls, ["A", "A"])
        XCTAssertNil(store.pendingActionRef)
        provider.respond(at: 1, with: [])
    }

    func testDeleteTargetsTheKeptFolderAndReportsRuntimeErrors() async {
        let provider = FakeChatFilesProvider()
        let store = ChatFilesStore(debounce: .zero)
        store.update(trigger("A"), provider: provider)
        await waitUntil { provider.pending.count == 1 }
        provider.respond(at: 0, with: [])

        let entry = InspectorArtifact(id: "/p/library/budget/q1/b.xlsx", path: "/p/library/budget/q1/b.xlsx", source: "In the project", origin: .generated, ref: "library/budget/q1/b.xlsx")
        let removed = await store.deleteKept(entry, sessionId: "A")
        XCTAssertNil(removed)
        XCTAssertEqual(provider.removed.map(\.path), ["library/budget"])

        provider.actionError = APIError.serverError("Only kept files can be deleted")
        let message = await store.deleteKept(entry, sessionId: "A")
        XCTAssertEqual(message, "Only kept files can be deleted")

        let upload = InspectorArtifact(id: "/u/a.pdf", path: "/u/a.pdf", source: "upload", origin: .uploaded, ref: "uploads/a.pdf")
        let refused = await store.keep(upload, sessionId: "A")
        XCTAssertNotNil(refused)
        XCTAssertTrue(provider.kept.isEmpty)
        await waitUntil { provider.pending.count == 2 }
        for pending in provider.pending.dropFirst() {
            pending.continuation.resume(returning: Self.listing("A", paths: []))
        }
    }

    func testTheStoreHandsTheTimelineTheKeptRedirectsOfItsSessionOnly() async {
        let provider = FakeChatFilesProvider()
        let store = ChatFilesStore(debounce: .zero)
        store.update(trigger("A"), provider: provider)
        await waitUntil { provider.pending.count == 1 }
        provider.pending[0].continuation.resume(returning: ChatFilesListing(
            sessionId: "A", sessionRoot: "/p/chats/A", libraryRoot: "/p/library",
            entries: [ChatFileEntry(path: "library/r/r.html", area: .library, absolutePath: "/p/library/r/r.html", size: 1, modifiedAt: 1, promoted: true, sourceSessionId: "A", keptFrom: "artifacts/r/r.html")]
        ))
        await waitUntil { store.listing != nil }
        XCTAssertEqual(store.keptRedirects(for: "A"), ["/p/chats/A/artifacts/r/r.html": "/p/library/r/r.html"])
        XCTAssertTrue(store.keptRedirects(for: "B").isEmpty)
    }
}

/// Files list: wire decode, kind families, filter / counts and the chat a delete addresses.
@MainActor
final class ProjectLibraryCatalogTests: XCTestCase {
    private func entry(
        _ path: String,
        project: String = "p1",
        session: String? = "s1",
        title: String? = nil,
        spec: String? = nil
    ) -> ProjectArtifactEntry {
        ProjectArtifactEntry(
            file: ChatFileEntry(
                path: path,
                area: path.hasPrefix("library/") ? .library : .session,
                absolutePath: "/\(project)/\(path)",
                size: 1,
                modifiedAt: 1
            ),
            projectId: project,
            sessionId: session,
            sessionTitle: title,
            specKind: spec
        )
    }

    func testDecodesTheRuntimeListingAndDropsMalformedRows() throws {
        let raw: [String: Any] = [
            "success": true,
            "scope": "all",
            "truncated": true,
            "projects": [["id": "p1", "name": "Taxes", "libraryRoot": "/p1/library"]],
            "entries": [
                ["path": "artifacts/a.html", "area": "session", "absolutePath": "/p1/chats/s1/artifacts/a.html",
                 "size": 3, "modifiedAt": 5, "projectId": "p1", "sessionId": "s1", "sessionTitle": "Q3",
                 "specKind": "dashboard", "promoted": true],
                ["path": "library/x/x.md", "area": "library", "absolutePath": "/p1/library/x/x.md", "projectId": "p1"],
                ["path": "artifacts/b.html", "area": "session", "absolutePath": "/b.html"]
            ]
        ]
        let listing = try ProjectArtifactsListing.decode(raw, scope: .all, projectId: nil)
        XCTAssertEqual(listing.entries.count, 2)
        XCTAssertTrue(listing.truncated)
        XCTAssertEqual(listing.projectName("p1"), "Taxes")
        XCTAssertEqual(listing.entries[0].sessionTitle, "Q3")
        XCTAssertEqual(listing.entries[0].category, .dashboards)
        XCTAssertTrue(listing.entries[0].file.promoted)
        XCTAssertFalse(listing.entries[0].isKept)
        XCTAssertTrue(listing.entries[1].isKept)
        XCTAssertNil(listing.entries[1].sessionId)
        XCTAssertThrowsError(try ProjectArtifactsListing.decode(["success": false, "error": "nope"], scope: .project, projectId: nil))
    }

    func testCategoriesComeFromTheFileKindTable() {
        XCTAssertEqual(LibraryCategory.of(path: "artifacts/r.docx", specKind: nil), .documents)
        XCTAssertEqual(LibraryCategory.of(path: "artifacts/r.pdf", specKind: nil), .documents)
        XCTAssertEqual(LibraryCategory.of(path: "skill_output/n.md", specKind: nil), .documents)
        XCTAssertEqual(LibraryCategory.of(path: "artifacts/deck.pptx", specKind: nil), .presentations)
        XCTAssertEqual(LibraryCategory.of(path: "artifacts/t.xlsx", specKind: nil), .spreadsheets)
        XCTAssertEqual(LibraryCategory.of(path: "artifacts/rows.csv", specKind: nil), .spreadsheets)
        XCTAssertEqual(LibraryCategory.of(path: "artifacts/d/d.html", specKind: "dashboard"), .dashboards)
        XCTAssertEqual(LibraryCategory.of(path: "artifacts/board/board.html", specKind: "whiteboard"), .webPages)
        XCTAssertEqual(LibraryCategory.of(path: "artifacts/page.HTML", specKind: nil), .webPages)
        XCTAssertEqual(LibraryCategory.of(path: "artifacts/chart.png", specKind: nil), .images)
        XCTAssertEqual(LibraryCategory.of(path: "artifacts/data.json", specKind: nil), .other)
    }

    func testFiltersByKindCategoryAndSearchAndCountsTheChips() {
        let entries = [
            entry("artifacts/Übersicht.html", title: "Steuern"),
            entry("artifacts/deck.pptx", title: "Pitch"),
            entry("library/notes/notes.md", project: "p2", session: nil)
        ]
        let names = ["p2": "Garden"]
        XCTAssertEqual(LibraryCatalog.categories(in: entries), [.documents, .presentations, .webPages])
        XCTAssertEqual(LibraryCatalog.filter(entries, category: .presentations, query: "").map(\.file.path), ["artifacts/deck.pptx"])
        XCTAssertEqual(LibraryCatalog.filter(entries, category: nil, query: "uber").map(\.file.path), ["artifacts/Übersicht.html"])
        XCTAssertEqual(LibraryCatalog.filter(entries, category: nil, query: "pitch").map(\.file.path), ["artifacts/deck.pptx"])
        XCTAssertEqual(
            LibraryCatalog.filter(entries, category: nil, query: "garden", projectName: { names[$0] }).map(\.file.path),
            ["library/notes/notes.md"]
        )
        XCTAssertEqual(LibraryCatalog.counts(entries), LibraryCatalog.Counts(all: 3, kept: 1, fromChats: 2))
        XCTAssertEqual(LibraryCatalog.filter(entries, kind: .kept, category: nil, query: "").map(\.file.path), ["library/notes/notes.md"])
        XCTAssertEqual(LibraryCatalog.filter(entries, kind: .fromChats, category: nil, query: "").count, 2)
    }

    func testADeleteAddressesAChatOfTheEntrysProject() {
        let orphan = entry("library/x/x.html", session: nil)
        let sibling = entry("artifacts/a.html", session: "s9")
        let elsewhere = entry("artifacts/b.html", project: "p2", session: "s2")
        XCTAssertEqual(entry("library/y/y.html", session: "s4").inspectorArtifact.keptUnit, "library/y")
        XCTAssertEqual(LibraryCatalog.removalSessionId(for: entry("library/y/y.html", session: "s4"), in: [], displayedSessionId: nil, displayedProjectId: nil), "s4")
        XCTAssertEqual(LibraryCatalog.removalSessionId(for: orphan, in: [elsewhere, sibling], displayedSessionId: nil, displayedProjectId: nil), "s9")
        XCTAssertEqual(LibraryCatalog.removalSessionId(for: orphan, in: [elsewhere], displayedSessionId: "s5", displayedProjectId: "p1"), "s5")
        XCTAssertNil(LibraryCatalog.removalSessionId(for: orphan, in: [elsewhere], displayedSessionId: "s5", displayedProjectId: "p2"))
    }
}
