import MokunGUIKit
import XCTest
@testable import Mokun

/// The files of a chat project as one list: the store behind the home's Files tab and the Library page, Keep and
/// Delete, the one-time clean-up of older copies, the delete-chat sheet's model and the list/grid choice. The
/// runtime is a stub; every name and path is invented.
@MainActor
private final class FilesStub: ProjectArtifactsProviding {
    var entries: [ProjectArtifactEntry]
    var listCalls = 0
    var merges: [String?] = []
    var mergeResult = ChatLibraryMerge(merged: 0, differing: 0)
    var kept: [(sessionId: String, path: String)] = []
    var removed: [(sessionId: String, path: String)] = []
    var chatFiles: [String: [ChatFileEntry]] = [:]
    var failure: Error?
    /// What the runtime does to its listing when a file is kept: the session row becomes the library entry.
    var appliesKeep = true

    init(entries: [ProjectArtifactEntry]) { self.entries = entries }

    func listProjectArtifacts(projectId: String?, scope: ProjectArtifactScope) async throws -> ProjectArtifactsListing {
        listCalls += 1
        return ProjectArtifactsListing(
            scope: scope, requestedProjectId: projectId,
            projects: [.init(id: "garden", name: "Garden", libraryRoot: "/g/library")], entries: entries, truncated: false
        )
    }

    func mergeChatLibraryCopies(projectId: String?) async throws -> ChatLibraryMerge {
        merges.append(projectId)
        if let failure { throw failure }
        return mergeResult
    }

    func listChatFiles(sessionId: String) async throws -> ChatFilesListing {
        if let failure { throw failure }
        return ChatFilesListing(sessionId: sessionId, sessionRoot: "/g/chats/\(sessionId)", libraryRoot: "/g/library", entries: chatFiles[sessionId] ?? [])
    }

    func keepChatFile(sessionId: String, path: String) async throws -> ChatFileKeep {
        if let failure { throw failure }
        kept.append((sessionId, path))
        let unit = ChatDeleteFilesModel.unit(of: path)
        let name = (unit as NSString).lastPathComponent
        let keep = ChatFileKeep(path: "library/\(name)/\((path as NSString).lastPathComponent)", absolutePath: "/g/library/\(name)/\((path as NSString).lastPathComponent)", oldPath: path)
        if appliesKeep, let index = entries.firstIndex(where: { $0.file.path == path }) {
            entries[index] = entries[index].kept(as: keep)
        }
        return keep
    }

    func removeChatLibraryEntry(sessionId: String, path: String) async throws {
        if let failure { throw failure }
        removed.append((sessionId, path))
        entries.removeAll { $0.file.path == path || $0.file.path.hasPrefix(path + "/") }
    }
}

/// A runtime listing of several projects, in the given sidebar order.
@MainActor
private final class AcrossStub: ProjectArtifactsProviding {
    let entries: [ProjectArtifactEntry]
    let projects: [ProjectArtifactsListing.Project]
    init(entries: [ProjectArtifactEntry], projects: [ProjectArtifactsListing.Project]) {
        self.entries = entries
        self.projects = projects
    }

    func listProjectArtifacts(projectId: String?, scope: ProjectArtifactScope) async throws -> ProjectArtifactsListing {
        ProjectArtifactsListing(scope: scope, requestedProjectId: projectId, projects: projects, entries: entries, truncated: false)
    }

    func mergeChatLibraryCopies(projectId: String?) async throws -> ChatLibraryMerge { ChatLibraryMerge(merged: 0, differing: 0) }
    func listChatFiles(sessionId: String) async throws -> ChatFilesListing {
        ChatFilesListing(sessionId: sessionId, sessionRoot: "/x", libraryRoot: "/x/library", entries: [])
    }
    func keepChatFile(sessionId: String, path: String) async throws -> ChatFileKeep { throw APIError.decodingError }
    func removeChatLibraryEntry(sessionId: String, path: String) async throws {}
}

@MainActor
final class ProjectFilesTests: XCTestCase {
    private func entry(
        _ path: String, session: String? = "s1", title: String? = "Plan the beds", age: Double = 1, size: Int = 10
    ) -> ProjectArtifactEntry {
        let kept = path.hasPrefix("library/")
        return ProjectArtifactEntry(
            file: ChatFileEntry(
                path: path, area: kept ? .library : .session, absolutePath: "/g/\(kept ? "" : "chats/\(session ?? "x")/")\(path)",
                size: size, modifiedAt: 1_700_000_000_000 - age * 60_000, promoted: kept, sourceSessionId: kept ? session : nil
            ),
            projectId: "garden", sessionId: session, sessionTitle: title
        )
    }

    private var mixed: [ProjectArtifactEntry] {
        [
            entry("artifacts/beds/beds.html", age: 5),
            entry("library/calendar/calendar.html", session: "s2", title: "Planting calendar", age: 1),
            entry("skill_output/notes.md", session: "s2", title: "Planting calendar", age: 30),
            entry("library/layout/layout.png", age: 90)
        ]
    }

    private func trigger(_ scope: ProjectArtifactScope = .project) -> ProjectLibraryStore.Trigger {
        ProjectLibraryStore.Trigger(projectId: "garden", scope: scope, filesRevision: 0, isConnected: true)
    }

    private func loadedStore(_ stub: FilesStub, ledger: LibraryMergeLedger = LibraryMergeLedger()) async -> ProjectLibraryStore {
        let store = ProjectLibraryStore(ledger: ledger)
        store.update(trigger(), provider: stub)
        await waitUntil { store.listing != nil && !store.isLoading }
        addTeardownBlock { @MainActor in store.cancelPendingWork() }
        return store
    }

    // MARK: One collection

    func testAMixedListingIsOneListNewestFirstWithCountsForTheChips() async {
        let store = await loadedStore(FilesStub(entries: mixed))
        XCTAssertEqual(store.visibleEntries.map(\.file.path), [
            "library/calendar/calendar.html", "artifacts/beds/beds.html", "skill_output/notes.md", "library/layout/layout.png"
        ])
        XCTAssertEqual(store.counts, LibraryCatalog.Counts(all: 4, kept: 2, fromChats: 2))
        store.kind = .kept
        XCTAssertEqual(store.visibleEntries.map(\.file.path), ["library/calendar/calendar.html", "library/layout/layout.png"])
        store.kind = .fromChats
        XCTAssertEqual(store.visibleEntries.map(\.file.path), ["artifacts/beds/beds.html", "skill_output/notes.md"])
        store.kind = .all
        store.category = .images
        XCTAssertEqual(store.visibleEntries.map(\.file.path), ["library/layout/layout.png"])
        XCTAssertEqual(store.counts.all, 4, "the chips count before the type filter")
    }

    func testTheChatFilterLimitsTheListAndTheCounts() async {
        let store = await loadedStore(FilesStub(entries: mixed))
        store.kind = .kept
        store.sessionFilter = "s2"
        XCTAssertEqual(store.visibleEntries.map(\.file.path), ["library/calendar/calendar.html"])
        XCTAssertEqual(store.counts, LibraryCatalog.Counts(all: 2, kept: 1, fromChats: 1))
    }

    // MARK: Project chips

    private func project(_ id: String, _ name: String) -> ProjectArtifactsListing.Project {
        .init(id: id, name: name, libraryRoot: "/p/\(id)/library")
    }

    private func file(_ path: String, in projectId: String, session: String? = "s1", age: Double = 1) -> ProjectArtifactEntry {
        ProjectArtifactEntry(
            file: ChatFileEntry(
                path: path, area: .session, absolutePath: "/p/\(projectId)/\(path)", size: 5,
                modifiedAt: 1_700_000_000_000 - age * 60_000
            ),
            projectId: projectId, sessionId: session, sessionTitle: "Plan"
        )
    }

    private var acrossProjects: [ProjectArtifactEntry] {
        [
            file("artifacts/a.html", in: "kitchen", age: 1), file("artifacts/b.html", in: "garden", age: 2),
            file("artifacts/c.html", in: "kitchen", age: 3), file("artifacts/d.png", in: "kitchen", session: "s2", age: 4)
        ]
    }

    private let sidebarOrder: [ProjectArtifactsListing.Project] = [
        .init(id: "garden", name: "Garden", libraryRoot: ""), .init(id: "attic", name: "Attic", libraryRoot: ""),
        .init(id: "kitchen", name: "Kitchen", libraryRoot: "")
    ]

    func testProjectChipsFollowTheListingOrderCountFilesAndHideProjectsWithoutFiles() {
        let chips = LibraryCatalog.projectChips(acrossProjects, projects: sidebarOrder, selected: nil)
        XCTAssertEqual(chips.map(\.id), ["garden", "kitchen"], "attic has no files")
        XCTAssertEqual(chips.map(\.count), [1, 3])
        XCTAssertEqual(chips.map(\.name), ["Garden", "Kitchen"])
    }

    func testProjectChipsNeedTwoProjectsWithFilesUnlessOneIsSelected() {
        let kitchenOnly = acrossProjects.filter { $0.projectId == "kitchen" }
        XCTAssertTrue(LibraryCatalog.projectChips(kitchenOnly, projects: sidebarOrder, selected: nil).isEmpty)
        XCTAssertTrue(LibraryCatalog.projectChips([], projects: sidebarOrder, selected: nil).isEmpty)
        XCTAssertEqual(
            LibraryCatalog.projectChips(kitchenOnly, projects: sidebarOrder, selected: "kitchen").map(\.id), ["kitchen"],
            "the selected chip is the way back"
        )
    }

    func testASelectedProjectChipStaysAtZero() {
        let chips = LibraryCatalog.projectChips(acrossProjects, projects: sidebarOrder, selected: "attic")
        XCTAssertEqual(chips.map(\.id), ["garden", "attic", "kitchen"])
        XCTAssertEqual(chips.map(\.count), [1, 0, 3])
    }

    func testTheProjectFilterLimitsTheListTheCountsAndLeavesTheChipCountsAlone() async {
        let stub = AcrossStub(entries: acrossProjects, projects: sidebarOrder)
        let store = ProjectLibraryStore(scope: .all, ledger: LibraryMergeLedger())
        store.update(.init(projectId: nil, scope: .all, filesRevision: 0, isConnected: true), provider: stub)
        await waitUntil { store.listing != nil && !store.isLoading }
        addTeardownBlock { @MainActor in store.cancelPendingWork() }
        store.projectFilter = "kitchen"
        store.category = .images
        XCTAssertEqual(store.visibleEntries.map(\.file.path), ["artifacts/d.png"])
        XCTAssertEqual(store.scopedEntries.count, 3, "the kind chips count the project only")
        XCTAssertEqual(store.projectChips.map(\.count), [1, 3], "project chips ignore the project and type filters")
        store.sessionFilter = "s2"
        XCTAssertEqual(store.projectChips.map(\.id), ["kitchen"])
        XCTAssertEqual(store.projectChips.map(\.count), [1], "a chat filter narrows the chip counts")
        store.projectFilter = nil
        store.sessionFilter = nil
        store.category = nil
        XCTAssertEqual(store.visibleEntries.count, 4)
    }

    func testTheCatalogFilterTakesAProjectId() {
        let kitchen = LibraryCatalog.filter(acrossProjects, category: nil, projectId: "kitchen", query: "")
        XCTAssertEqual(kitchen.map(\.file.path), ["artifacts/a.html", "artifacts/c.html", "artifacts/d.png"])
        XCTAssertEqual(LibraryCatalog.filter(acrossProjects, category: nil, projectId: "attic", query: "").count, 0)
        XCTAssertEqual(LibraryCatalog.filter(acrossProjects, category: nil, query: "").count, 4)
    }

    /// The origin column words the runtime's `origin` (`LibraryOriginTests` holds the table); a file still in its
    /// chat belongs to that chat, a kept file with no recorded origin says nothing.
    func testTheOriginColumnFollowsTheRuntimesOrigin() {
        func from(_ entry: ProjectArtifactEntry) -> String? {
            LibraryCatalog.originText(of: entry, titles: LibraryCatalog.chatTitles(in: [entry]))
        }
        XCTAssertEqual(from(entry("artifacts/a.html", title: "Plan the beds")), "Plan the beds")
        XCTAssertEqual(from(entry("artifacts/a.html", title: nil)), "Untitled chat")
        XCTAssertNil(from(entry("library/x/x.html", session: nil, title: nil)))
        let design = ProjectArtifactEntry(
            file: ChatFileEntry(
                path: "library/pitch/pitch.html", area: .library, absolutePath: "/g/library/pitch/pitch.html", size: 1, modifiedAt: 1,
                origin: .design(designProjectId: "d", designName: "Pitch Deck", folderName: "Brand")
            ),
            projectId: "garden"
        )
        XCTAssertEqual(from(design), "From design “Pitch Deck”")
    }

    // MARK: Keep and delete

    func testKeepReplacesTheRowInPlaceAndSurvivesARefresh() async {
        let stub = FilesStub(entries: mixed)
        let store = await loadedStore(stub)
        let beds = store.entries.first { $0.file.path == "artifacts/beds/beds.html" }!

        let error = await store.keep(beds)

        XCTAssertNil(error)
        XCTAssertEqual(stub.kept.map(\.path), ["artifacts/beds/beds.html"])
        XCTAssertEqual(stub.kept.map(\.sessionId), ["s1"])
        XCTAssertEqual(store.entries.count, 4, "one row, not a copy beside the original")
        let now = store.entries.first { $0.file.path == "library/beds/beds.html" }
        XCTAssertEqual(now?.isKept, true)
        XCTAssertEqual(now?.file.keptFrom, "artifacts/beds/beds.html")
        XCTAssertEqual(now?.sessionTitle, "Plan the beds")
        XCTAssertFalse(store.entries.contains { $0.file.path == "artifacts/beds/beds.html" })
        XCTAssertEqual(store.counts, LibraryCatalog.Counts(all: 4, kept: 3, fromChats: 1))

        await waitUntil("the quiet refresh") { stub.listCalls >= 2 }
        await waitUntil { store.pendingActionRef == nil }
        XCTAssertEqual(store.entries.filter { $0.file.path.hasSuffix("beds.html") }.map(\.file.path), ["library/beds/beds.html"])
    }

    func testKeepRefusesWhatIsAlreadyKeptOrNotAChatsFile() async {
        let stub = FilesStub(entries: mixed)
        let store = await loadedStore(stub)
        let alreadyKept = store.entries.first { $0.file.path == "library/calendar/calendar.html" }!
        let refused = await store.keep(alreadyKept)
        XCTAssertNotNil(refused)
        XCTAssertTrue(stub.kept.isEmpty)

        stub.failure = APIError.serverError("A chat of the project is generating")
        let beds = store.entries.first { $0.file.path == "artifacts/beds/beds.html" }!
        let message = await store.keep(beds)
        XCTAssertEqual(message, "A chat of the project is generating")
        XCTAssertEqual(store.entries.first { $0.file.path == "artifacts/beds/beds.html" }?.isKept, false, "a failed keep changes nothing")
    }

    func testDeleteOfAKeptFileGoesThroughAChatOfTheProjectAndTheRowLeaves() async {
        let stub = FilesStub(entries: mixed + [entry("library/calendar/print.pdf", session: "s2", title: "Planting calendar", age: 2)])
        let store = await loadedStore(stub)
        let calendar = store.entries.first { $0.file.path == "library/calendar/calendar.html" }!
        let sessionId = LibraryCatalog.removalSessionId(for: calendar, in: store.entries, displayedSessionId: nil, displayedProjectId: nil)
        XCTAssertEqual(sessionId, "s2")

        let error = await store.delete(calendar, sessionId: sessionId)

        XCTAssertNil(error)
        XCTAssertEqual(stub.removed.map(\.path), ["library/calendar"])
        XCTAssertEqual(stub.removed.map(\.sessionId), ["s2"])
        XCTAssertFalse(store.entries.contains { $0.file.path.hasPrefix("library/calendar") }, "the whole folder is gone from the list")
        XCTAssertEqual(store.entries.count, 3)
        let noChat = await store.delete(calendar, sessionId: nil)
        XCTAssertNotNil(noChat)
    }

    // MARK: Older copies

    func testTheCleanUpRunsOncePerProjectAndRunAndTheDifferingLineSurvivesReopening() async {
        let stub = FilesStub(entries: mixed)
        stub.mergeResult = ChatLibraryMerge(merged: 0, differing: 2)
        let ledger = LibraryMergeLedger()
        let first = await loadedStore(stub, ledger: ledger)
        await waitUntil("the clean-up") { first.differingCopies == 2 }
        XCTAssertEqual(stub.merges, ["garden"])

        let reopened = await loadedStore(stub, ledger: ledger)
        await waitUntil { reopened.differingCopies == 2 }
        XCTAssertEqual(stub.merges, ["garden"], "asked once per project and run")
        XCTAssertEqual(reopened.entries.count, 4, "differing copies show as they are")
    }

    func testAMergeThatChangedFilesRelistsAndAFailedOneIsAskedAgain() async {
        let stub = FilesStub(entries: mixed)
        stub.failure = APIError.serverError("A chat is generating")
        let ledger = LibraryMergeLedger()
        let first = await loadedStore(stub, ledger: ledger)
        await waitUntil { stub.merges.count == 1 }
        XCTAssertEqual(first.differingCopies, 0)

        stub.failure = nil
        stub.mergeResult = ChatLibraryMerge(merged: 1, differing: 0)
        let second = await loadedStore(stub, ledger: ledger)
        await waitUntil("the second clean-up") { stub.merges.count == 2 }
        await waitUntil("the relist after a merge") { stub.listCalls >= 3 }
        XCTAssertEqual(second.differingCopies, 0)
    }

    func testTheLibraryPageCleansUpEveryProjectItListsOnce() async {
        let stub = FilesStub(entries: mixed)
        let store = ProjectLibraryStore(scope: .all, ledger: LibraryMergeLedger())
        store.update(trigger(.all), provider: stub)
        await waitUntil { stub.merges == ["garden"] }
        store.cancelPendingWork()
    }

    // MARK: View choice

    func testTheListIsTheDefaultViewAndTheChoiceIsStoredByRawValue() {
        XCTAssertEqual(ProjectFilesViewMode.stored(MokunDefaultsKey.Default.projectFilesViewMode), .list)
        XCTAssertEqual(ProjectFilesViewMode.stored(""), .list)
        XCTAssertEqual(ProjectFilesViewMode.stored("bogus"), .list)
        XCTAssertEqual(ProjectFilesViewMode.stored(ProjectFilesViewMode.grid.rawValue), .grid)
        let defaults = UserDefaults(suiteName: "mokun-project-files-\(UUID().uuidString)")!
        defaults.set(ProjectFilesViewMode.grid.rawValue, forKey: MokunDefaultsKey.projectFilesViewMode)
        XCTAssertEqual(ProjectFilesViewMode.stored(defaults.string(forKey: MokunDefaultsKey.projectFilesViewMode) ?? ""), .grid)
    }

    func testRelativeDatesAreEmptyWithoutATime() {
        XCTAssertEqual(LibraryDates.relative(0), "")
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        XCTAssertEqual(LibraryDates.relative(1_700_000_000_400, now: now), LibraryDates.relative(1_700_000_000_000, now: now))
        XCTAssertFalse(LibraryDates.relative(1_700_000_000_000, now: Date(timeIntervalSince1970: 1_700_003_600)).isEmpty)
    }

    // MARK: Delete-chat sheet

    private func chatListing(_ sessionId: String = "s1") -> ChatFilesListing {
        func file(_ path: String, area: ChatFileEntry.Area = .session, by: String? = nil) -> ChatFileEntry {
            ChatFileEntry(path: path, area: area, absolutePath: "/g/\(path)", size: 1, modifiedAt: 1, promoted: by != nil, sourceSessionId: by)
        }
        return ChatFilesListing(sessionId: sessionId, sessionRoot: "/g/chats/\(sessionId)", libraryRoot: "/g/library", entries: [
            file("artifacts/report/index.html"), file("artifacts/report/style.css"), file("skill_output/deck.pptx"),
            file("uploads/brief.pdf"), file("library/budget/budget.xlsx", area: .library, by: sessionId),
            file("library/theirs/theirs.html", area: .library, by: "other-chat")
        ])
    }

    func testTheSheetListsTheChatsOwnFilesAsUnitsAndNotOtherChatsKeptFiles() {
        let files = ChatDeleteFilesModel.files(of: chatListing())
        XCTAssertEqual(files.map(\.id), ["artifacts/report", "skill_output/deck.pptx", "uploads/brief.pdf", "library/budget"])
        XCTAssertEqual(files.map(\.isKept), [false, false, false, true])
        XCTAssertEqual(files.map(\.canKeep), [true, true, false, false], "uploads cannot be kept, kept files already are")
        XCTAssertEqual(files.map(\.name), ["report", "deck.pptx", "brief.pdf", "budget"])
    }

    func testTheSheetCountsWhatGoesAndKeepingFromItMovesTheRowToStays() async {
        let stub = FilesStub(entries: [])
        stub.chatFiles["s1"] = chatListing().entries
        let model = ChatDeleteFilesModel()
        model.load(sessionId: "s1", provider: stub)
        await waitUntil("the sheet") { model.phase == .sheet }
        XCTAssertEqual(model.deletedCount, 3)
        XCTAssertEqual(model.deleteTitle, "Delete chat and 3 files")

        let report = model.files.first { $0.id == "artifacts/report" }!
        await model.keep(report, sessionId: "s1", provider: stub)

        XCTAssertEqual(stub.kept.map(\.path), ["artifacts/report/index.html"])
        XCTAssertEqual(model.files.first { $0.id == "artifacts/report" }?.isKept, true)
        XCTAssertEqual(model.deletedCount, 2)
        XCTAssertEqual(model.deleteTitle, "Delete chat and 2 files")
        XCTAssertNil(model.failure)
    }

    func testAChatWithoutFilesOrWithAnUnreadableListingKeepsThePlainAlert() async {
        let stub = FilesStub(entries: [])
        let empty = ChatDeleteFilesModel()
        empty.load(sessionId: "none", provider: stub)
        await waitUntil { empty.phase == .plain }
        XCTAssertEqual(empty.deleteTitle, "Delete chat")

        stub.failure = APIError.serverError("down")
        let broken = ChatDeleteFilesModel()
        broken.load(sessionId: "s1", provider: stub)
        await waitUntil { broken.phase == .plain }

        let allKept = ChatDeleteFilesModel()
        stub.failure = nil
        stub.chatFiles["k"] = [chatListing("k").entries[4]]
        allKept.load(sessionId: "k", provider: stub)
        await waitUntil { allKept.phase == .sheet }
        XCTAssertEqual(allKept.deleteTitle, "Delete chat", "only kept files: nothing goes with the chat")
    }

    func testAFailedKeepFromTheSheetLeavesTheRowAndSaysWhy() async {
        let stub = FilesStub(entries: [])
        stub.chatFiles["s1"] = chatListing().entries
        let model = ChatDeleteFilesModel()
        model.load(sessionId: "s1", provider: stub)
        await waitUntil { model.phase == .sheet }
        stub.failure = APIError.serverError("The chat is generating")
        await model.keep(model.files[0], sessionId: "s1", provider: stub)
        XCTAssertEqual(model.failure, "The chat is generating")
        XCTAssertEqual(model.files[0].isKept, false)
        XCTAssertEqual(model.deletedCount, 3)
    }

    // MARK: Wording, rows and the home's overview

    func testTheFilterChipsReadAllInProjectOnlyInAChatInContext() {
        XCTAssertEqual(ProjectFilesFilter.allCases.map(\.title), ["All", "In project", "Only in a chat", "In context"])
    }

    func testTheSaveWordingFollowsWhereTheFileGoes() {
        XCTAssertEqual(FileSaveTarget.project.actionTitle, "Save to project")
        XCTAssertEqual(FileSaveTarget.library.actionTitle, "Save to Library")
        XCTAssertEqual(FileSaveTarget.project.stateTitle, "In project")
        XCTAssertEqual(FileSaveTarget.library.stateTitle, "In Library")
        XCTAssertEqual(FileSaveTarget(project: .sharedChatPlaceholder(rootPath: "/c")), .library, "a chat without a project saves to the Library")
        XCTAssertEqual(FileSaveTarget(project: nil), .project)
        XCTAssertEqual(ArtifactKeepAction(kind: .keep, target: .library) {}.title, "Save to Library")
        XCTAssertEqual(ArtifactKeepAction(kind: .keep) {}.shortTitle, "Save to project")
    }

    func testARowsSecondLineNamesTheChatTheDateAndTheSize() {
        let chatFile = entry("artifacts/beds/beds.html", size: 2048)
        let line = LibraryCatalog.detailLine(of: chatFile, titles: LibraryCatalog.chatTitles(in: [chatFile]), projectName: nil)
        XCTAssertTrue(line.hasPrefix("From “Plan the beds” · "), line)
        XCTAssertTrue(line.hasSuffix(" · 2 KB"), line)
        let added = ProjectArtifactEntry(
            file: ChatFileEntry(path: "library/u/u.pdf", area: .library, absolutePath: "/g/library/u/u.pdf", size: 0, modifiedAt: 0, origin: .user),
            projectId: "garden", sessionId: nil, sessionTitle: nil
        )
        XCTAssertEqual(LibraryCatalog.detailLine(of: added, titles: [:], projectName: "Garden"), "Garden · Added by you")
    }

    func testTheOverviewStatesOnlyWhatIsSetAndSuggestsOneThing() throws {
        let bare = try JSONDecoder().decode(
            ChatProject.self, from: Data(#"{"id":"g","name":"G","rootPath":"/p/g","documents":[],"readOnlyPaths":[]}"#.utf8)
        )
        let empty = ProjectHomeGlance(project: bare, instructions: "", memoryCount: 0, indexStatus: nil, libraryEntries: [])
        XCTAssertEqual(empty.facts, [], "zeros are no facts")
        XCTAssertEqual(empty.suggestion, .addFiles)
        let inContext = entry("library/calendar/calendar.html", session: "s2", title: "Planting calendar").settingInContext(true)
        let some = ProjectHomeGlance(project: bare, instructions: "", memoryCount: 7, indexStatus: nil, libraryEntries: [inContext])
        XCTAssertEqual(some.facts, [.filesInContext(1), .memories(7)])
        XCTAssertEqual(some.suggestion, .addReadOnlyFolder)
    }

    func testRecentFilesAreTheNewestOnesWhateverTheirState() throws {
        let bare = try JSONDecoder().decode(
            ChatProject.self, from: Data(#"{"id":"g","name":"G","rootPath":"/p/g","documents":[],"readOnlyPaths":[]}"#.utf8)
        )
        let glance = ProjectHomeGlance(project: bare, instructions: "", memoryCount: nil, indexStatus: nil, libraryEntries: mixed)
        XCTAssertEqual(glance.fileCount, 4)
        XCTAssertEqual(glance.recentFiles.map(\.file.path), ["library/calendar/calendar.html", "artifacts/beds/beds.html", "skill_output/notes.md"])
    }

    func testTheHomesChatListGroupsLikeTheSidebarAndFoldsAutomationRuns() {
        let calendar = Calendar(identifier: .gregorian)
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let nowMillis = now.timeIntervalSince1970 * 1000
        func chat(_ id: String, ageMinutes: Double, agent: String? = nil) -> SessionSummary {
            SessionSummary(
                id: id, title: id, updatedAt: nowMillis - ageMinutes * 60_000, messageCount: 2, projectName: nil, workspaceRoot: nil,
                origin: agent.map { SessionRunOrigin(agent: $0, trigger: "schedule", scheduledFor: nil) }
            )
        }
        let groups = ProjectHomeChatList.groups(
            [chat("a", ageMinutes: 1), chat("r1", ageMinutes: 2, agent: "Close month"), chat("old", ageMinutes: 60 * 24 * 20), chat("r2", ageMinutes: 60 * 24 * 21, agent: "Close month")],
            scope: "garden", now: now, calendar: calendar
        )
        XCTAssertEqual(groups.map(\.bucket), [.today, .older])
        let items = groups.flatMap(\.items)
        XCTAssertEqual(items.compactMap { if case .runs(let runs) = $0 { return runs.count } else { return nil } }, [2])
        XCTAssertEqual(ProjectHomeChatList.fileCounts(mixed), ["s1": 1, "s2": 1], "a saved file with no recorded origin names no chat")
    }

    func testTheHomesRowDateIsTheTimeTheWeekdayOrTheShortDate() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        let locale = Locale(identifier: "en_US")
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        func text(daysAgo: Double) -> String {
            ProjectHomeChatList.dateText(millis: (now.timeIntervalSince1970 - daysAgo * 86_400) * 1000, now: now, calendar: calendar, locale: locale)
        }
        XCTAssertTrue(text(daysAgo: 0).contains(":"))
        XCTAssertEqual(text(daysAgo: 3).count, 3, "a weekday abbreviation")
        XCTAssertFalse(text(daysAgo: 30).contains(":"))
        XCTAssertEqual(ProjectHomeChatList.dateText(millis: 0, now: now, calendar: calendar, locale: locale), "")
    }

    func testPreviewLineDropsTheTitleRepeat() {
        let line = ProjectHomeChatList.previewLine
        XCTAssertEqual(line("Harbor timetable Here is the plan", "Harbor timetable"), "Here is the plan")
        XCTAssertEqual(line("Harbor timetable: Here is the plan", "Harbor timetable"), "Here is the plan")
        XCTAssertEqual(line("harbor-timetable \u{2014} ferries run hourly", "Harbor timetable\u{2026}"), "ferries run hourly")
        XCTAssertEqual(line("Harbors are busy", "Harbor"), "Harbors are busy", "a title must end on a word boundary")
        XCTAssertNil(line("Harbor timetable", "Harbor timetable"))
        XCTAssertEqual(line("Harbor timetable", ""), "Harbor timetable")
        XCTAssertNil(line(nil, "Harbor"))
        XCTAssertEqual(line("\u{6E2F}\u{306E}\u{6642}\u{523B}\u{8868} \u{4ECA}\u{65E5}\u{306E}\u{4FBF}", "\u{6E2F}\u{306E}\u{6642}\u{523B}\u{8868}"), "\u{4ECA}\u{65E5}\u{306E}\u{4FBF}")
    }
}
