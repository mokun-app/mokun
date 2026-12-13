import XCTest
@testable import Mokun

/// The files list's origin column, the add-files flow and the group-by-chat view. The runtime is a stub; every
/// name and path is invented.
@MainActor
private final class AddStub: ProjectArtifactsProviding {
    var refusals: [String: String] = [:]
    var added: [String] = []

    func listProjectArtifacts(projectId: String?, scope: ProjectArtifactScope) async throws -> ProjectArtifactsListing {
        ProjectArtifactsListing(scope: scope, requestedProjectId: projectId, projects: [], entries: [], truncated: false)
    }

    func mergeChatLibraryCopies(projectId: String?) async throws -> ChatLibraryMerge { ChatLibraryMerge(merged: 0, differing: 0) }

    func listChatFiles(sessionId: String) async throws -> ChatFilesListing {
        ChatFilesListing(sessionId: sessionId, sessionRoot: "/s", libraryRoot: "/l", entries: [])
    }

    func keepChatFile(sessionId: String, path: String) async throws -> ChatFileKeep { throw APIError.decodingError }
    func removeChatLibraryEntry(sessionId: String, path: String) async throws {}

    func addChatProjectLibraryFile(projectId: String, path: String) async throws -> ChatLibraryAdd {
        if let reason = refusals[(path as NSString).lastPathComponent] { throw APIError.serverError(reason) }
        added.append(path)
        return ChatLibraryAdd(ref: "library/x", name: "x")
    }
}

@MainActor
final class LibraryOriginTests: XCTestCase {
    private func entry(
        _ path: String, origin: LibraryOrigin? = nil, session: String? = nil, title: String? = nil, age: Double = 0
    ) -> ProjectArtifactEntry {
        let kept = path.hasPrefix("library/")
        return ProjectArtifactEntry(
            file: ChatFileEntry(
                path: path, area: kept ? .library : .session, absolutePath: "/g/\(path)", size: 1,
                modifiedAt: 1_800_000_000_000 - age * 60_000, promoted: kept, origin: origin
            ),
            projectId: "garden", sessionId: session, sessionTitle: title
        )
    }

    private func text(_ entry: ProjectArtifactEntry, titles: [String: String] = [:]) -> String? {
        LibraryCatalog.originText(of: entry, titles: titles.isEmpty ? LibraryCatalog.chatTitles(in: [entry]) : titles)
    }

    // MARK: Wording

    func testEveryOriginKindHasItsWording() {
        XCTAssertEqual(text(entry("library/a/a.md", origin: .chat(sessionId: "s1"), session: "s1", title: "Plan the beds")), "Plan the beds")
        XCTAssertEqual(
            text(entry("library/b/b.md", origin: .design(designProjectId: "d1", designName: "Pitch Deck", folderName: "Brand"))),
            "From design “Pitch Deck”"
        )
        XCTAssertEqual(text(entry("library/c/c.md", origin: .automation(name: "Weekly digest"))), "From automation “Weekly digest”")
        XCTAssertEqual(text(entry("library/d/d.md", origin: .user)), "Added by you")
    }

    func testAKeptFileWithoutAnOriginSaysNothing() {
        XCTAssertNil(text(entry("library/e/e.md", session: "s1", title: "Plan the beds")))
    }

    func testAFileStillInItsChatBelongsToThatChat() {
        let file = entry("artifacts/beds/beds.html", session: "s1", title: "Plan the beds")
        XCTAssertEqual(text(file), "Plan the beds")
        XCTAssertEqual(file.chatSessionId, "s1")
    }

    func testAChatOriginWithoutATitleReadsUntitled() {
        XCTAssertEqual(text(entry("library/a/a.md", origin: .chat(sessionId: "s9")), titles: ["s1": "Other"]), "Untitled chat")
    }

    func testAChatOriginTakesItsTitleFromAnotherEntryOfTheListing() {
        let other = entry("artifacts/x/x.md", session: "s9", title: "Compost ratios")
        let kept = entry("library/a/a.md", origin: .chat(sessionId: "s9"))
        XCTAssertEqual(text(kept, titles: LibraryCatalog.chatTitles(in: [kept, other])), "Compost ratios")
    }

    func testOnlyAChatOriginLeadsToAChat() {
        XCTAssertEqual(entry("library/a/a.md", origin: .chat(sessionId: "s1")).chatSessionId, "s1")
        XCTAssertNil(entry("library/b/b.md", origin: .user, session: "s1").chatSessionId)
        XCTAssertNil(entry("library/c/c.md", origin: .automation(name: "x"), session: "s1").chatSessionId)
    }

    func testTheOriginDecodesFromTheListing() throws {
        func origin(_ wire: [String: Any]?) -> LibraryOrigin? {
            var entry: [String: Any] = ["path": "library/x/x.md", "area": "library", "absolutePath": "/g/library/x/x.md"]
            if let wire { entry["origin"] = wire }
            return ChatFileEntry(wire: entry)?.origin
        }
        XCTAssertEqual(origin(["kind": "chat", "sessionId": "s1"]), .chat(sessionId: "s1"))
        XCTAssertEqual(
            origin(["kind": "design", "designProjectId": "d1", "designName": "Pitch Deck", "folderName": "Brand"]),
            .design(designProjectId: "d1", designName: "Pitch Deck", folderName: "Brand")
        )
        XCTAssertEqual(origin(["kind": "automation", "name": "Weekly digest"]), .automation(name: "Weekly digest"))
        XCTAssertEqual(origin(["kind": "user"]), .user)
        XCTAssertNil(origin(["kind": "chat"]))
        XCTAssertNil(origin(["kind": "somethingNew"]))
        XCTAssertNil(origin(nil))
    }

    // MARK: Group by chat

    func testFilesGroupUnderTheirChatsKeptAndNotKeptAlike() {
        let entries = [
            entry("artifacts/a/a.md", session: "s1", title: "Plan the beds", age: 5),
            entry("library/b/b.md", origin: .chat(sessionId: "s1"), session: "s1", title: "Plan the beds", age: 10),
            entry("artifacts/c/c.md", session: "s2", title: "Compost ratios", age: 1),
            entry("library/d/d.md", origin: .user, age: 3),
            entry("library/e/e.md", age: 2)
        ]
        let groups = LibraryGrouping.byChat(entries, titles: LibraryCatalog.chatTitles(in: entries))
        XCTAssertEqual(groups.map(\.title), ["Compost ratios", "Not from a chat", "Plan the beds"])
        XCTAssertEqual(groups[1].entries.map(\.fileName), ["d.md", "e.md"])
        XCTAssertEqual(groups[2].entries.map(\.fileName), ["a.md", "b.md"])
        XCTAssertNil(groups[1].sessionId)
    }

    func testGroupsAreOrderedByTheirNewestFile() {
        let entries = [
            entry("artifacts/a/a.md", session: "s1", title: "Old chat", age: 100),
            entry("artifacts/b/b.md", session: "s2", title: "New chat", age: 1),
            entry("artifacts/c/c.md", session: "s1", title: "Old chat", age: 200)
        ]
        XCTAssertEqual(LibraryGrouping.byChat(entries, titles: ["s1": "Old chat", "s2": "New chat"]).map(\.title), ["New chat", "Old chat"])
    }

    func testNothingGroupsToNothing() {
        XCTAssertTrue(LibraryGrouping.byChat([], titles: [:]).isEmpty)
    }

    // MARK: Adding files

    private func addStore(_ stub: AddStub) -> ProjectLibraryStore {
        let store = ProjectLibraryStore(scope: .project, ledger: LibraryMergeLedger())
        store.update(
            ProjectLibraryStore.Trigger(projectId: "garden", scope: .project, filesRevision: 0, isConnected: false),
            provider: stub
        )
        return store
    }

    func testEveryDroppedFileIsAddedInTurn() async {
        let stub = AddStub()
        let outcome = await addStore(stub).add(
            [URL(fileURLWithPath: "/Users/alice/Desktop/seeds.pdf"), URL(fileURLWithPath: "/Users/alice/Desktop/Notes", isDirectory: true)],
            toProject: "garden"
        )
        XCTAssertEqual(stub.added, ["/Users/alice/Desktop/seeds.pdf", "/Users/alice/Desktop/Notes"])
        XCTAssertEqual(outcome.addedCount, 2)
        XCTAssertNil(outcome.refusalLine)
    }

    func testARefusedFileIsOneLineWithTheRuntimesReason() async {
        let stub = AddStub()
        stub.refusals["huge.mov"] = "It is larger than 25 MB."
        let outcome = await addStore(stub).add([URL(fileURLWithPath: "/Users/alice/Desktop/huge.mov")], toProject: "garden")
        XCTAssertEqual(outcome.addedCount, 0)
        XCTAssertEqual(outcome.refusalLine, "“huge.mov” was not added: It is larger than 25 MB.")
    }

    func testAMixedDropAddsWhatItCanAndNamesWhatItCannot() async {
        let stub = AddStub()
        stub.refusals["a.mov"] = "It is larger than 25 MB."
        stub.refusals["b.mov"] = "It is larger than 25 MB."
        let outcome = await addStore(stub).add(
            ["a.mov", "ok.pdf", "b.mov"].map { URL(fileURLWithPath: "/Users/alice/Desktop/\($0)") }, toProject: "garden"
        )
        XCTAssertEqual(stub.added, ["/Users/alice/Desktop/ok.pdf"])
        XCTAssertEqual(outcome.addedCount, 1)
        XCTAssertEqual(outcome.refusals.map(\.name), ["a.mov", "b.mov"])
        XCTAssertEqual(outcome.refusalLine, "Some files were not added: It is larger than 25 MB.")
    }

    func testAStoreWithoutAPortAddsNothing() async {
        let outcome = await ProjectLibraryStore().add([URL(fileURLWithPath: "/Users/alice/Desktop/seeds.pdf")], toProject: "garden")
        XCTAssertTrue(outcome.isEmpty)
    }
}
