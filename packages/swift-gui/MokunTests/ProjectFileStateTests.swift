import XCTest
@testable import Mokun

/// The two states of a project's files — In context and Recently deleted — as the files list and Knowledge › Sources
/// read them: one listing, one store. The runtime is a stub; every name and path is invented.
@MainActor
private final class FileStateStub: ProjectArtifactsProviding {
    var entries: [ProjectArtifactEntry]
    var deleted: [DeletedProjectFile] = []
    /// Every runtime call in order, as "verb ref".
    var calls: [String] = []
    /// A refusal for the next `setChatProjectFileInContext` (the runtime's own words).
    var contextRefusal: String?
    var restoreRenamed = false
    var deletedId: String? = "del-1"
    /// Per project: what `listDeletedProjectFiles` answers; every ask and every restore / purge target is logged.
    var deletedByProject: [String: [DeletedProjectFile]] = [:]
    var deletedAsks: [String] = []
    var projectCalls: [String] = []

    init(entries: [ProjectArtifactEntry]) { self.entries = entries }

    func listProjectArtifacts(projectId: String?, scope: ProjectArtifactScope) async throws -> ProjectArtifactsListing {
        ProjectArtifactsListing(
            scope: scope, requestedProjectId: projectId,
            projects: [.init(id: "garden", name: "Garden", libraryRoot: "/g/library")], entries: entries, truncated: false
        )
    }

    func mergeChatLibraryCopies(projectId: String?) async throws -> ChatLibraryMerge { ChatLibraryMerge(merged: 0, differing: 0) }

    func listChatFiles(sessionId: String) async throws -> ChatFilesListing {
        ChatFilesListing(sessionId: sessionId, sessionRoot: "/g/chats/\(sessionId)", libraryRoot: "/g/library", entries: [])
    }

    func keepChatFile(sessionId: String, path: String) async throws -> ChatFileKeep {
        calls.append("keep \(path)")
        let name = (ChatDeleteFilesModel.unit(of: path) as NSString).lastPathComponent
        let file = (path as NSString).lastPathComponent
        return ChatFileKeep(path: "library/\(name)/\(file)", absolutePath: "/g/library/\(name)/\(file)", oldPath: path)
    }

    func removeChatLibraryEntry(sessionId: String, path: String) async throws {}

    func deleteChatLibraryEntry(sessionId: String, path: String) async throws -> ChatFileDeletion {
        calls.append("delete \(path)")
        return ChatFileDeletion(deletedId: deletedId)
    }

    func setChatProjectFileInContext(projectId: String, ref: String, inContext: Bool) async throws {
        calls.append("context \(inContext) \(ref)")
        if let contextRefusal { throw APIError.serverError(contextRefusal) }
    }

    func takeChatProjectDocumentOutOfContext(projectId: String, storedPath: String) async throws {
        calls.append("takeOut \(storedPath)")
    }

    func listDeletedProjectFiles(projectId: String) async throws -> [DeletedProjectFile] {
        deletedAsks.append(projectId)
        return deletedByProject[projectId] ?? deleted
    }

    func restoreDeletedProjectFile(projectId: String, id: String) async throws -> DeletedFileRestore {
        calls.append("restore \(id)")
        projectCalls.append("restore \(projectId) \(id)")
        let name = restoreRenamed ? "plan-2.md" : "plan.md"
        return DeletedFileRestore(path: "library/\(name)", absolutePath: "/g/library/\(name)", renamed: restoreRenamed, redirected: true)
    }

    func purgeDeletedProjectFile(projectId: String, id: String) async throws {
        calls.append("purge \(id)")
        projectCalls.append("purge \(projectId) \(id)")
    }
}

@MainActor
final class ProjectFileStateTests: XCTestCase {
    private func file(
        _ path: String, area: ChatFileEntry.Area, inContext: Bool = false, age: Double = 1, session: String? = "s1"
    ) -> ProjectArtifactEntry {
        let absolute = area == .session ? "/g/chats/s1/\(path)" : "/g/\(path)"
        return ProjectArtifactEntry(
            file: ChatFileEntry(
                path: path, area: area, absolutePath: absolute, size: 2048, modifiedAt: 1_700_000_000_000 - age * 60_000,
                promoted: area == .library, origin: area == .document ? .user : nil, inContext: inContext
            ),
            projectId: "garden", sessionId: area == .document ? nil : session, sessionTitle: "Plan the beds"
        )
    }

    private var mixed: [ProjectArtifactEntry] {
        [
            file("artifacts/beds/beds.html", area: .session, age: 4),
            file("library/calendar/calendar.html", area: .library, inContext: true, age: 1),
            file("library/layout/layout.png", area: .library, age: 9),
            file("documents/seed-list.pdf", area: .document, inContext: true, age: 30)
        ]
    }

    private func loaded(_ stub: FileStateStub) async -> ProjectLibraryStore {
        let store = ProjectLibraryStore(ledger: LibraryMergeLedger())
        store.update(.init(projectId: "garden", scope: .project, filesRevision: 0, isConnected: true), provider: stub)
        await waitUntil { store.listing != nil && !store.isLoading }
        addTeardownBlock { @MainActor in store.cancelPendingWork() }
        return store
    }

    // MARK: In context

    func testInContextIsAFilterAndAnOlderDocumentIsListedOnceNeitherKeptNorFromAChat() async {
        let store = await loaded(FileStateStub(entries: mixed))
        XCTAssertEqual(store.counts, LibraryCatalog.Counts(all: 4, kept: 2, fromChats: 1, inContext: 2))
        store.kind = .inContext
        XCTAssertEqual(store.visibleEntries.map(\.file.path), ["library/calendar/calendar.html", "documents/seed-list.pdf"])
        store.kind = .fromChats
        XCTAssertEqual(store.visibleEntries.map(\.file.path), ["artifacts/beds/beds.html"])
        store.kind = .kept
        XCTAssertFalse(store.visibleEntries.contains { $0.isDocument })
        let document = mixed[3]
        XCTAssertEqual(LibraryCatalog.originText(of: document, titles: [:]), "Added by you")
        XCTAssertNil(document.chatSessionId)
    }

    func testSourcesAndTheFilesTabReadOneListing() async {
        let stub = FileStateStub(entries: mixed)
        let store = await loaded(stub)
        store.kind = .inContext
        XCTAssertEqual(store.contextEntries.map(\.id), store.visibleEntries.map(\.id))
        XCTAssertEqual(store.contextEntries.count, store.counts.inContext)
        _ = await store.setInContext(mixed[2], true)
        XCTAssertEqual(store.contextEntries.count, 3, "a change in the list shows in Sources without a second read")
    }

    func testAKeptFileTogglesInContextAndAFileInItsChatIsRefused() async {
        let stub = FileStateStub(entries: mixed)
        let store = await loaded(stub)
        let layout = mixed[2]
        let r1 = await store.setInContext(layout, true)
        XCTAssertNil(r1)
        XCTAssertEqual(stub.calls, ["context true library/layout/layout.png"])
        XCTAssertTrue(store.entries.first { $0.id == layout.id }?.isInContext == true)
        let r2 = await store.removeFromContext(store.entries.first { $0.id == layout.id }!)
        XCTAssertNil(r2)
        XCTAssertTrue(store.entries.contains { $0.id == layout.id }, "a kept file stays when it leaves the context")
        XCTAssertFalse(store.entries.first { $0.id == layout.id }?.isInContext == true)

        stub.calls = []
        let r3 = await store.setInContext(mixed[0], true)
        XCTAssertNotNil(r3, "the file is still in its chat")
        XCTAssertTrue(stub.calls.isEmpty, "the runtime is never asked")
    }

    func testAnOlderDocumentLeavesTheContextWithItsStoredPath() async {
        let stub = FileStateStub(entries: mixed)
        let store = await loaded(stub)
        let r4 = await store.removeFromContext(mixed[3])
        XCTAssertNil(r4)
        XCTAssertEqual(stub.calls, ["takeOut documents/seed-list.pdf"])
        XCTAssertFalse(store.entries.contains { $0.isDocument })
    }

    func testKeepAndAddKeepsFirstThenMarksTheKeptRef() async {
        let stub = FileStateStub(entries: mixed)
        let store = await loaded(stub)
        let r5 = await store.keepAndAddToContext(mixed[0])
        XCTAssertNil(r5)
        XCTAssertEqual(stub.calls, ["keep artifacts/beds/beds.html", "context true library/beds/beds.html"])
        let result = store.entries.first { $0.file.path == "library/beds/beds.html" }
        XCTAssertEqual(result?.isKept, true)
        XCTAssertEqual(result?.isInContext, true)
    }

    func testWhenTheRuntimeRefusesTheContextTheFileStaysKeptAndTheReasonIsShown() async {
        let stub = FileStateStub(entries: mixed)
        stub.contextRefusal = "The project already has 50 documents."
        let store = await loaded(stub)
        let error = await store.keepAndAddToContext(mixed[0])
        XCTAssertEqual(error, "The project already has 50 documents.")
        let result = store.entries.first { $0.file.path == "library/beds/beds.html" }
        XCTAssertEqual(result?.isKept, true)
        XCTAssertEqual(result?.isInContext, false)
    }

    func testTheRuntimesInContextFactAndDocumentAreaDecode() throws {
        let wire: [String: Any] = [
            "path": "documents/seed-list.pdf", "area": "document", "absolutePath": "/g/documents/seed-list.pdf",
            "size": 12, "modifiedAt": 5, "projectId": "garden", "origin": ["kind": "user"], "inContext": true
        ]
        let entry = try XCTUnwrap(ProjectArtifactEntry(wire: wire))
        XCTAssertTrue(entry.isDocument)
        XCTAssertTrue(entry.isInContext)
        XCTAssertEqual(entry.file.origin, .user)
        let project = try JSONDecoder().decode(ChatProject.self, from: Data(
            #"{"id":"g","name":"Garden","rootPath":"/g","documents":[{"storedPath":"library/a/a.md","ref":"library/a/a.md"},{"storedPath":"documents/b.md"}]}"#.utf8
        ))
        XCTAssertEqual(project.documents.map(\.ref), ["library/a/a.md", nil])
        XCTAssertEqual(project.documentCount, 2, "both kinds count as files in context")
    }

    // MARK: Recently deleted

    func testDeletingKeepsTheDeletedIdForTheUndoAndTheRowGoesAtOnce() async {
        let stub = FileStateStub(entries: mixed)
        let store = await loaded(stub)
        let r6 = await store.delete(mixed[1], sessionId: "s1")
        XCTAssertNil(r6)
        XCTAssertEqual(stub.calls, ["delete library/calendar"])
        XCTAssertEqual(store.lastDeletedId, "del-1")
        XCTAssertFalse(store.entries.contains { $0.file.path == "library/calendar/calendar.html" })

        let outcome = await store.undoDelete(deletedId: "del-1", projectId: "garden")
        XCTAssertNil(outcome.error)
        XCTAssertEqual(stub.calls.last, "restore del-1")
    }

    func testTheDeletedListComesFromTheRuntimeWithItsOwnExpiry() async {
        let stub = FileStateStub(entries: mixed)
        let expires = Date(timeIntervalSince1970: 1_800_000_000)
        stub.deleted = [
            DeletedProjectFile(id: "d1", ref: "library/plan.md", name: "plan.md", deletedAt: expires.addingTimeInterval(-86_400), expiresAt: expires)
        ]
        let store = await loaded(stub)
        XCTAssertEqual(store.deleted.map(\.id), ["d1"])
        XCTAssertEqual(store.deleted.first?.expiresAt, expires)
        store.showsDeleted = true
        XCTAssertTrue(store.showsDeleted)
    }

    func testRestoreReportsARenameAndEmptiesTheListView() async {
        let stub = FileStateStub(entries: mixed)
        stub.restoreRenamed = true
        stub.deleted = [DeletedProjectFile(id: "d1", ref: "library/plan.md", name: "plan.md", deletedAt: .now, expiresAt: .now.addingTimeInterval(60))]
        let store = await loaded(stub)
        store.showsDeleted = true
        let outcome = await store.restore(store.deleted[0])
        XCTAssertNil(outcome.error)
        XCTAssertTrue(outcome.renamed)
        XCTAssertEqual(outcome.restoredName, "plan-2.md")
        XCTAssertTrue(store.deleted.isEmpty)
        XCTAssertFalse(store.showsDeleted, "nothing is left to show")
    }

    func testTheAllProjectsPageLoadsAndAddressesTheDeletedFilesOfTheSelectedProject() async {
        let stub = FileStateStub(entries: mixed)
        stub.deletedByProject = [
            "garden": [DeletedProjectFile(id: "g1", ref: "library/plan.md", name: "plan.md", deletedAt: .now, expiresAt: .now.addingTimeInterval(60))],
            "kitchen": [DeletedProjectFile(id: "k1", ref: "library/menu.md", name: "menu.md", deletedAt: .now, expiresAt: .now.addingTimeInterval(60))]
        ]
        let store = ProjectLibraryStore(scope: .all, ledger: LibraryMergeLedger())
        store.update(.init(projectId: nil, scope: .all, filesRevision: 0, isConnected: true), provider: stub)
        await waitUntil { store.listing != nil && !store.isLoading }
        addTeardownBlock { @MainActor in store.cancelPendingWork() }
        XCTAssertTrue(store.deleted.isEmpty, "no project selected, nothing to list")
        XCTAssertTrue(stub.deletedAsks.isEmpty)

        store.projectFilter = "kitchen"
        await waitUntil { !store.deleted.isEmpty }
        XCTAssertEqual(store.deleted.map(\.id), ["k1"])
        XCTAssertEqual(stub.deletedAsks, ["kitchen"])

        store.showsDeleted = true
        let restored = await store.restore(store.deleted[0])
        XCTAssertNil(restored.error)
        let purgedError = await store.purge(DeletedProjectFile(id: "k2", ref: "library/x", name: "x", deletedAt: .now, expiresAt: .now))
        XCTAssertNil(purgedError)
        XCTAssertEqual(stub.projectCalls, ["restore kitchen k1", "purge kitchen k2"])

        store.projectFilter = "garden"
        XCTAssertTrue(store.deleted.isEmpty, "the other project's entries go at once")
        XCTAssertFalse(store.showsDeleted)
        await waitUntil { !store.deleted.isEmpty }
        XCTAssertEqual(store.deleted.map(\.id), ["g1"])

        store.showsDeleted = true
        store.projectFilter = nil
        XCTAssertTrue(store.deleted.isEmpty)
        XCTAssertFalse(store.showsDeleted)
        let notConnected = await store.restore(DeletedProjectFile(id: "g1", ref: "library/plan.md", name: "plan.md", deletedAt: .now, expiresAt: .now))
        XCTAssertNotNil(notConnected.error, "without a selected project there is no store to restore from")
    }

    func testPurgeErasesOneEntry() async {
        let stub = FileStateStub(entries: mixed)
        stub.deleted = [
            DeletedProjectFile(id: "d1", ref: "library/a.md", name: "a.md", deletedAt: .now, expiresAt: .now.addingTimeInterval(60)),
            DeletedProjectFile(id: "d2", ref: "library/b.md", name: "b.md", deletedAt: .now, expiresAt: .now.addingTimeInterval(60))
        ]
        let store = await loaded(stub)
        let r7 = await store.purge(store.deleted[0])
        XCTAssertNil(r7)
        XCTAssertEqual(stub.calls, ["purge d1"])
        XCTAssertEqual(store.deleted.map(\.id), ["d2"])
    }

    func testTheRuntimesDeletedEntryDecodesBothTimeForms() throws {
        let entry = try XCTUnwrap(DeletedProjectFile(wire: [
            "id": "d1", "ref": "library/plan/plan.md", "name": "plan.md",
            "deletedAt": "2026-11-01T10:00:00.000Z", "expiresAt": "2026-12-01T10:00:00Z",
            "origin": ["kind": "chat", "sessionId": "s1"], "keptBy": "s1"
        ]))
        XCTAssertEqual(entry.origin, .chat(sessionId: "s1"))
        XCTAssertGreaterThan(entry.expiresAt, entry.deletedAt)
        XCTAssertNil(DeletedProjectFile(wire: ["id": "", "ref": "library/x"]))
    }
}
