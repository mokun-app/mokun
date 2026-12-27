import XCTest
@testable import Mokun

/// The store is a projection of the runtime-owned project index: these tests
/// drive it against an in-memory runtime fake and a temp Application Support
/// root, never the user's live data.
@MainActor
final class ChatProjectStoreTests: XCTestCase {
    private var root: URL!
    private var defaults: UserDefaults!
    /// The store holds its runtime weakly (like the app's API service); keep fakes alive here.
    private var runtimes: [ChatProjectRuntimeFake] = []

    override func setUp() async throws {
        try await super.setUp()
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-store-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defaults = InMemoryDefaults()
    }

    override func tearDown() async throws {
        if let root { try? FileManager.default.removeItem(at: root) }
        root = nil
        defaults = nil
        runtimes = []
        try await super.tearDown()
    }

    private var indexURL: URL {
        root
            .appendingPathComponent("Chat Projects", isDirectory: true)
            .appendingPathComponent("index.json")
    }

    private func makeStore(runtime: ChatProjectRuntimeFake? = nil) -> ChatProjectStore {
        let store = ChatProjectStore(appSupportRoot: root, defaults: defaults)
        if let runtime { runtimes.append(runtime) }
        store.runtimeAPI = runtime
        return store
    }

    private func makeConnectedStore() async -> (ChatProjectStore, ChatProjectRuntimeFake) {
        let runtime = ChatProjectRuntimeFake(root: root)
        let store = makeStore(runtime: runtime)
        await store.refresh()
        return (store, runtime)
    }

    private func writeIndex(_ json: String) throws {
        try FileManager.default.createDirectory(at: indexURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(json.utf8).write(to: indexURL)
    }

    // MARK: - Order

    /// Before the runtime answers, the list already stands in the user's order, pinned projects on top.
    func testTheLaunchSnapshotFollowsTheIndexOrder() throws {
        try writeIndex("""
        {"schemaVersion": 4, "projectOrder": ["kiln", "garden", "loom"], "projects": [
          {"id": "garden", "name": "Garden", "rootPath": "/Users/alice/garden", "createdAt": 1, "updatedAt": 3},
          {"id": "loom", "name": "Loom", "rootPath": "/Users/alice/loom", "createdAt": 1, "updatedAt": 2, "pinned": true},
          {"id": "kiln", "name": "Kiln", "rootPath": "/Users/alice/kiln", "createdAt": 1, "updatedAt": 1}
        ]}
        """)
        XCTAssertEqual(makeStore().chatTabProjects.filter { !$0.isSharedChatSpace }.map(\.id), ["loom", "kiln", "garden"])
    }

    func testReorderShowsAtOnceKeepsTheRuntimesAnswerAndRollsBackOnRefusal() async throws {
        let (store, runtime) = await makeConnectedStore()
        _ = try await store.createProject(name: "Alpha")
        _ = try await store.createProject(name: "Beta")
        let before = store.chatTabProjects.map(\.id)
        XCTAssertEqual(before.count, 3)

        try await store.reorderProjects(ids: before.reversed())
        XCTAssertEqual(runtime.orders.last, before.reversed(), "every id goes to the runtime, in the new order")
        XCTAssertEqual(store.chatTabProjects.map(\.id), before.reversed())

        runtime.reorderRefusal = "That project cannot be placed."
        do {
            try await store.reorderProjects(ids: before)
            XCTFail("a refusal throws")
        } catch {
            XCTAssertTrue(error.localizedDescription.contains("cannot be placed"), "the runtime's text is the message")
        }
        XCTAssertEqual(store.chatTabProjects.map(\.id), before.reversed(), "the list is back as it was")
    }

    // MARK: - Launch (before any runtime)

    func testFreshInstallResolvesTheSharedChatWorkspace() throws {
        let store = makeStore()
        XCTAssertEqual(store.projects.map(\.id), [ChatProject.sharedChatId])
        XCTAssertTrue(store.activeProject?.isSharedChatSpace == true)
        let workspace = try store.ensureActiveProjectRoot()
        XCTAssertEqual(workspace.path, MokunAppPaths.chatWorkspaceURL(under: root).path)
        XCTAssertTrue(FileManager.default.fileExists(atPath: workspace.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: indexURL.path), "the Mac never writes the index")
    }

    func testLaunchReadsTheIndexWithoutRewritingItAndHonorsTheLegacyActiveProject() throws {
        let alphaRoot = root.appendingPathComponent("alpha").path
        let json = """
        {"schemaVersion":4,"activeProjectId":"alpha","projects":[
          {"id":"alpha","name":"Alpha","summary":"","rootPath":"\(alphaRoot)","createdAt":1,"updatedAt":2,
           "documents":[{"storedPath":"documents/a.md"}],
           "readOnlyPaths":[{"path":"/reference","label":"Reference","isDirectory":true}]},
          {"id":"broken"},
          {"id":"default-chat","name":"Mokun Chat","summary":"","rootPath":"/Users/elsewhere/Chat Workspace","createdAt":0,"updatedAt":0,"documents":[],"readOnlyPaths":[]}
        ]}
        """
        try writeIndex(json)
        let before = try Data(contentsOf: indexURL)

        let store = makeStore()

        XCTAssertEqual(store.projects.map(\.id), ["alpha", ChatProject.sharedChatId], "one bad entry must not hide the rest")
        XCTAssertEqual(store.activeProject?.id, "alpha")
        let alpha = try XCTUnwrap(store.project(with: "alpha"))
        XCTAssertEqual(alpha.documents.first?.name, "a.md")
        XCTAssertEqual(alpha.readOnlyPaths.first?.id, "/reference", "legacy path entries without id still decode")
        XCTAssertEqual(
            store.project(with: ChatProject.sharedChatId)?.rootPath,
            MokunAppPaths.chatWorkspaceURL(under: root).path,
            "a restored index's foreign Chat Workspace path resolves locally"
        )
        XCTAssertEqual(try Data(contentsOf: indexURL), before)
    }

    func testActiveProjectIsAClientLocalChoice() async throws {
        let (store, runtime) = await makeConnectedStore()
        let project = try await store.createProject(name: "Work")
        try store.setActiveProject(try XCTUnwrap(store.project(with: ChatProject.sharedChatId)))

        let relaunched = makeStore(runtime: runtime)
        await relaunched.refresh()
        XCTAssertEqual(relaunched.activeProject?.id, ChatProject.sharedChatId)
        XCTAssertNotEqual(relaunched.activeProject?.id, project.id)
    }

    func testMarkViewedStampsTheRecordAndNeverThrows() async throws {
        let (store, runtime) = await makeConnectedStore()
        let project = try await store.createProject(name: "Seen")
        XCTAssertNil(store.project(with: project.id)?.lastViewedAt)

        await store.markViewed(project.id)
        XCTAssertEqual(runtime.viewed, [project.id])
        XCTAssertEqual(store.project(with: project.id)?.lastViewedAt, 42, "the runtime's stamp wins after the reload")

        // An older runtime without the call: the local stamp stays, nothing throws.
        runtime.markViewedError = APIError.serverError("unknown method")
        let shared = try XCTUnwrap(store.project(with: ChatProject.sharedChatId))
        await store.markViewed(shared.id)
        XCTAssertNotNil(store.project(with: shared.id)?.lastViewedAt)
    }

    func testLastViewedAtDecodesFromTheListing() throws {
        let json = #"{"id":"a","name":"A","rootPath":"/a","lastViewedAt":1700000000123}"#
        let project = try JSONDecoder().decode(ChatProject.self, from: Data(json.utf8))
        XCTAssertEqual(project.lastViewedAt, 1_700_000_000_123)
        let older = try JSONDecoder().decode(ChatProject.self, from: Data(#"{"id":"a","name":"A","rootPath":"/a"}"#.utf8))
        XCTAssertNil(older.lastViewedAt)
    }

    func testDesignSystemChoiceDecodesAndTravelsThroughTheUpdate() async throws {
        let pack = try JSONDecoder().decode(ChatProject.self, from: Data(#"{"id":"a","name":"A","rootPath":"/a","designSystem":"minimal"}"#.utf8))
        XCTAssertEqual(pack.designSystem, "minimal")
        let library = try JSONDecoder().decode(ChatProject.self, from: Data(#"{"id":"a","name":"A","rootPath":"/a","importedDesignSystem":"Fjord Brand"}"#.utf8))
        XCTAssertEqual(library.importedDesignSystem, "Fjord Brand")
        XCTAssertNil(library.designSystem)

        let (store, runtime) = await makeConnectedStore()
        let project = try await store.createProject(name: "Reports")
        try await store.updateDesignSystem(project, id: "minimal")
        XCTAssertEqual(runtime.updates.last?.fields["designSystem"] as? String, "minimal")
        XCTAssertEqual(store.project(with: project.id)?.designSystem, "minimal")

        try await store.updateDesignSystem(project, id: nil)
        XCTAssertTrue(runtime.updates.last?.fields["designSystem"] is NSNull, "nil clears it on the runtime")
        XCTAssertNil(store.project(with: project.id)?.designSystem)
    }

    func testADesignProjectNeverBecomesTheChatTabsProject() async throws {
        let (store, _) = await makeConnectedStore()
        let work = try await store.createProject(name: "Work")
        let design = try await store.createProject(name: "Site", design: ChatProjectDesign(outputType: "website"))
        XCTAssertEqual(store.activeProjectId, work.id, "creating a design keeps the Chat tab's project")

        try store.setActiveProject(design)
        XCTAssertEqual(store.activeProject?.id, work.id, "opening a design (its runtime) keeps the Chat tab's project")
        XCTAssertTrue(FileManager.default.fileExists(atPath: design.rootPath), "the design's folder is still prepared")

        // An older build stored a design project as the active one: the Chat tab falls back.
        defaults.set(design.id, forKey: MokunDefaultsKey.activeChatProjectId)
        let relaunched = makeStore(runtime: runtimes.last)
        await relaunched.refresh()
        XCTAssertEqual(relaunched.activeProject?.id, ChatProject.sharedChatId)
    }

    // MARK: - Mutations go through the runtime

    func testCreateSurvivesOneFailedListingAndNamesTheOrphanWhenItKeepsFailing() async throws {
        let (store, runtime) = await makeConnectedStore()
        runtime.failingListings = 1
        let project = try await store.createProject(name: "Retry")
        XCTAssertEqual(store.activeProject?.id, project.id)

        runtime.failingListings = 2
        do {
            _ = try await store.createProject(name: "Orphan")
            XCTFail("the list could not be refreshed")
        } catch ChatProjectStore.StoreError.createdButNotListed {}
        XCTAssertEqual(runtime.created.map(\.name), ["Retry", "Orphan"], "one create per attempt, never repeated")
    }

    func testMutationsWithoutARuntimeFailInsteadOfWritingLocally() async throws {
        let store = makeStore()
        do {
            _ = try await store.createProject(name: "Offline")
            XCTFail("creating a project needs the runtime")
        } catch ChatProjectStore.StoreError.runtimeUnavailable {}
        XCTAssertFalse(FileManager.default.fileExists(atPath: indexURL.path))
    }

    func testCreateRefreshesAndActivatesTheNewProject() async throws {
        let (store, runtime) = await makeConnectedStore()
        let project = try await store.createProject(name: "  Research  ", summary: "Papers", icon: "brain")
        XCTAssertEqual(runtime.created.first?.name, "Research")
        XCTAssertEqual(store.activeProjectId, project.id)
        XCTAssertTrue(store.projects.contains { $0.id == project.id })
    }

    func testRemovingAReadOnlyPathSendsTheRemainingEntries() async throws {
        let (store, runtime) = await makeConnectedStore()
        let project = try await store.createProject(name: "Paths")
        try await store.addReadOnlyPath(to: project, url: URL(fileURLWithPath: "/one"))
        try await store.addReadOnlyPath(to: project, url: URL(fileURLWithPath: "/two"))
        let current = try XCTUnwrap(store.project(with: project.id))
        let first = try XCTUnwrap(current.readOnlyPaths.first)

        try await store.removeReadOnlyPath(first, from: current)

        let sent = try XCTUnwrap(runtime.updates.last?.fields["readOnlyPaths"] as? [[String: Any]])
        XCTAssertEqual(sent.compactMap { $0["path"] as? String }, ["/two"])
        XCTAssertEqual(store.project(with: project.id)?.readOnlyPaths.map(\.path), ["/two"])
    }

    func testMemoryLinkToggleAddsAndRemovesAndSkipsTheSharedSpace() async throws {
        let (store, runtime) = await makeConnectedStore()
        let first = try await store.createProject(name: "First")
        let second = try await store.createProject(name: "Second")

        try await store.toggleMemoryLink(first, linkedProjectId: second.id)
        XCTAssertEqual(store.project(with: first.id)?.memoryLinkIds, [second.id])
        try await store.toggleMemoryLink(try XCTUnwrap(store.project(with: first.id)), linkedProjectId: second.id)
        XCTAssertEqual(store.project(with: first.id)?.memoryLinkIds, [])

        let callsBefore = runtime.updates.count
        try await store.toggleMemoryLink(first, linkedProjectId: ChatProject.sharedChatId)
        XCTAssertEqual(runtime.updates.count, callsBefore)
    }

    func testChatTabProjectsLeaveDesignsToTheDesignTab() async throws {
        let (store, _) = await makeConnectedStore()
        let notes = try await store.createProject(name: "Notes")
        let site = try await store.createProject(name: "Site", design: ChatProjectDesign(outputType: "website"))

        let ids = store.chatTabProjects.map(\.id)
        XCTAssertTrue(ids.contains(notes.id))
        XCTAssertFalse(ids.contains(site.id), "a design is never offered as a Chat-tab project or memory link")
    }

    // MARK: - Deletion

    func testDeletingSharedChatSpaceNeverReachesTheRuntime() async throws {
        let (store, runtime) = await makeConnectedStore()
        _ = try await store.createProject(name: "Other")
        let shared = try XCTUnwrap(store.projects.first { $0.isSharedChatSpace })
        do {
            try await store.deleteProject(shared)
            XCTFail("Shared project deletion must fail")
        } catch ChatProjectStore.DeleteProjectError.sharedChatSpace {}
        XCTAssertEqual(runtime.deleteCalls, 0)
    }

    func testDeletingLastRemainingProjectThrows() async throws {
        let (store, _) = await makeConnectedStore()
        let only = try XCTUnwrap(store.projects.first)
        do {
            try await store.deleteProject(only)
            XCTFail("Protected project deletion must fail")
        } catch {}
    }

    func testOrdinaryProjectIsDeletedByTheRuntimeAndActiveFallsBack() async throws {
        let (store, _) = await makeConnectedStore()
        let project = try await store.createProject(name: "Disposable")
        let wasActive = try await store.deleteProject(project)
        XCTAssertTrue(wasActive)
        XCTAssertFalse(store.projects.contains { $0.id == project.id })
        XCTAssertEqual(store.activeProject?.id, ChatProject.sharedChatId)
    }

    func testRejectedCleanupKeepsTheProjectAndAllowsRetry() async throws {
        let (store, runtime) = await makeConnectedStore()
        let project = try await store.createProject(name: "Retry")
        runtime.deleteResult = false
        do {
            try await store.deleteProject(project)
            XCTFail("Negative cleanup result must fail")
        } catch ChatProjectStore.DeleteProjectError.rejected {}
        XCTAssertTrue(store.projects.contains { $0.id == project.id })
        XCTAssertTrue(store.deletingProjectIds.isEmpty)
        runtime.deleteResult = true
        try await store.deleteProject(project)
        XCTAssertFalse(store.projects.contains { $0.id == project.id })
    }

    func testOfflineCleanupIsObservableAndKeepsTheProject() async throws {
        let (store, runtime) = await makeConnectedStore()
        let project = try await store.createProject(name: "Offline")
        runtime.deleteError = URLError(.cannotConnectToHost)
        do {
            try await store.deleteProject(project)
            XCTFail("Transport failure must be observable")
        } catch {}
        XCTAssertTrue(store.projects.contains { $0.id == project.id })
    }

    func testProjectSwitchDuringCleanupDoesNotStopTheNewActiveProject() async throws {
        let (store, runtime) = await makeConnectedStore()
        let project = try await store.createProject(name: "Deleting")
        let other = try XCTUnwrap(store.projects.first { $0.id != project.id })
        runtime.beforeDeleteResponse = { try store.setActiveProject(other) }
        let wasActive = try await store.deleteProject(project)
        XCTAssertFalse(wasActive)
        XCTAssertEqual(store.activeProjectId, other.id)
    }

    // MARK: - Appearance chrome

    func testDisplayIconIdUsesChosenIcon() {
        var chosen = project(id: "work", name: "Work", updatedAt: 1)
        chosen.icon = "rocket-launch"
        XCTAssertEqual(PhosphorIcons.displayId(for: chosen), "rocket-launch")
        XCTAssertEqual(PhosphorIcons.resolve(PhosphorIcons.displayId(for: chosen)).id, "rocket-launch")
    }

    func testDisplayIconIdFallsBackToChatCircleForSharedSpace() {
        let shared = project(id: ChatProject.sharedChatId, name: "Mokun Chat", updatedAt: 1)
        XCTAssertNil(shared.icon)
        XCTAssertEqual(PhosphorIcons.displayId(for: shared), PhosphorIcons.sharedChatFallbackId)
        XCTAssertEqual(
            PhosphorIcons.resolve(PhosphorIcons.displayId(for: shared)).id,
            "chat-circle"
        )
    }

    func testDisplayIconIdFallsBackToFolderCatalogForOrdinaryProject() {
        let ordinary = project(id: "notes", name: "Notes", updatedAt: 1)
        XCTAssertNil(PhosphorIcons.displayId(for: ordinary))
        XCTAssertEqual(PhosphorIcons.resolve(PhosphorIcons.displayId(for: ordinary)).id, PhosphorIcons.defaultId)
    }

    func testSharedSpaceHonorsAChosenIconOverTheChatFallback() {
        var shared = project(id: ChatProject.sharedChatId, name: "Mokun Chat", updatedAt: 1)
        shared.icon = "brain"
        XCTAssertEqual(PhosphorIcons.displayId(for: shared), "brain")
    }

    func testLegacyManifestWithDefaultChatToolGroupsStillDecodes() throws {
        let json = """
        {"id":"research","name":"Research","summary":"","rootPath":"/tmp/research","createdAt":1,"updatedAt":1,
         "documents":[],"readOnlyPaths":[],"defaultChatToolGroups":["web","code"]}
        """
        let decoded = try JSONDecoder().decode(ChatProject.self, from: Data(json.utf8))
        XCTAssertEqual(decoded.id, "research")
    }

    private func project(
        id: String,
        name: String,
        updatedAt: TimeInterval,
        rootPath: String = "/tmp/p"
    ) -> ChatProject {
        ChatProject(
            id: id,
            name: name,
            summary: "",
            instructions: nil,
            pinned: nil,
            rootPath: rootPath,
            createdAt: 0,
            updatedAt: updatedAt,
            documents: [],
            readOnlyPaths: []
        )
    }

    func testSettingsRootNamesOnlyARealChatProjectInChatMode() {
        let real = project(id: "research", name: "Research", updatedAt: 1, rootPath: "/tmp/chat-projects/research")
        let shared = project(id: ChatProject.sharedChatId, name: "Mokun Chat", updatedAt: 1, rootPath: "/tmp/chat-workspace")
        XCTAssertEqual(ChatProject.settingsRoot(mode: .chat, project: real), "/tmp/chat-projects/research")
        XCTAssertNil(ChatProject.settingsRoot(mode: .chat, project: shared))
        XCTAssertNil(ChatProject.settingsRoot(mode: .chat, project: nil))
        XCTAssertNil(ChatProject.settingsRoot(mode: .code, project: real), "Code has one project per runtime")
        XCTAssertNil(ChatProject.settingsRoot(mode: .chat, project: project(id: "x", name: "X", updatedAt: 1, rootPath: "")))
    }

    func testNodeCompileCacheLivesUnderTheConfigRoot() {
        let url = MokunAppPaths.nodeCompileCacheURL(under: root)
        XCTAssertEqual(url.lastPathComponent, "node-compile-cache")
        XCTAssertEqual(
            url.deletingLastPathComponent().standardizedFileURL.path,
            root.standardizedFileURL.path
        )
        var environment: [String: String] = [:]
        MokunAppPaths.applyNodeCompileCache(to: &environment, under: root)
        XCTAssertEqual(environment["NODE_COMPILE_CACHE"], url.path)
        XCTAssertTrue(FileManager.default.fileExists(atPath: url.path))
    }

    // MARK: - Archive

    func testArchivingHidesAProjectFromTheChatTabAndListsItAsArchivedUntilRestored() async throws {
        let (store, runtime) = await makeConnectedStore()
        let alpha = try await store.createProject(name: "Alpha", select: false)
        _ = try await store.createProject(name: "Beta", select: false)

        try await store.archiveProject(alpha)
        XCTAssertEqual(runtime.updates.last?.fields["archived"] as? Bool, true)
        XCTAssertFalse(store.chatTabProjects.contains { $0.id == alpha.id })
        XCTAssertEqual(store.archivedProjects.map(\.id), [alpha.id])
        XCTAssertNotNil(store.project(with: alpha.id), "an archived project can still be restored or deleted by id")
        XCTAssertTrue(store.allChatProjects.contains { $0.id == alpha.id })

        let archived = try XCTUnwrap(store.archivedProjects.first)
        try await store.restoreArchivedProject(archived)
        XCTAssertEqual(runtime.updates.last?.fields["archived"] as? Bool, false)
        XCTAssertTrue(store.chatTabProjects.contains { $0.id == alpha.id })
        XCTAssertTrue(store.archivedProjects.isEmpty)
    }

    func testArchivingTheActiveProjectFallsBackToTheSharedSpace() async throws {
        let (store, _) = await makeConnectedStore()
        let alpha = try await store.createProject(name: "Alpha")
        XCTAssertEqual(store.activeProject?.id, alpha.id)
        let wasActive = try await store.archiveProject(alpha)
        XCTAssertTrue(wasActive)
        XCTAssertTrue(store.activeProject?.isSharedChatSpace == true)
    }

    func testTheRuntimesRefusalReachesTheCaller() async throws {
        let (store, runtime) = await makeConnectedStore()
        runtime.archiveRefusal = "The shared chat space cannot be archived."
        let shared = try XCTUnwrap(store.project(with: ChatProject.sharedChatId))
        do {
            try await store.archiveProject(shared)
            XCTFail("expected a refusal")
        } catch {
            XCTAssertEqual(error.localizedDescription, "The shared chat space cannot be archived.")
        }
        XCTAssertTrue(store.archivedProjects.isEmpty)
    }

    func testTheWindowLeavesAnArchivedProjectOnlyWhenItIsOpen() {
        func target(open home: String? = nil, chat: String? = nil, active: String? = "beta") -> ChatProjectArchiveTarget {
            .after(archiving: "alpha", activeProjectId: active, openHomeId: home, openChatProjectId: chat)
        }
        XCTAssertEqual(target(), .stay)
        XCTAssertEqual(target(open: "alpha"), .sharedChat)
        XCTAssertEqual(target(chat: "alpha"), .sharedChat)
        XCTAssertEqual(target(active: "alpha"), .sharedChat)
        XCTAssertEqual(target(open: "beta", chat: "beta"), .stay)
    }
}

/// Defaults that never reach cfprefsd: a suite (even with `removePersistentDomain`)
/// leaves an empty `<suite>.plist` in ~/Library/Preferences, flushed minutes later.
/// Shared by the tests that need a store or a disclosure without writing a preferences file.
final class InMemoryDefaults: UserDefaults, @unchecked Sendable {
    private var values: [String: Any] = [:]

    override func object(forKey defaultName: String) -> Any? { values[defaultName] }
    override func string(forKey defaultName: String) -> String? { values[defaultName] as? String }
    override func set(_ value: Any?, forKey defaultName: String) { values[defaultName] = value }
    override func removeObject(forKey defaultName: String) { values[defaultName] = nil }
}

/// In-memory stand-in for the runtime's chat-project owner.
@MainActor
private final class ChatProjectRuntimeFake: ChatProjectAdministering {
    private let root: URL
    private(set) var records: [ChatProject]
    private(set) var created: [(name: String, summary: String, design: ChatProjectDesign?)] = []
    private(set) var briefs: [String?] = []
    private(set) var updates: [(id: String, fields: [String: Any])] = []
    var deleteResult = true
    var deleteError: Error?
    var deleteCalls = 0
    var beforeDeleteResponse: (() throws -> Void)?

    init(root: URL) {
        self.root = root
        records = [.sharedChatPlaceholder(rootPath: MokunAppPaths.chatWorkspaceURL(under: root).path)]
    }

    /// The next listings that fail (a runtime that drops the read after answering the write).
    var failingListings = 0

    func listChatProjectRecords() async throws -> [ChatProject] {
        if failingListings > 0 {
            failingListings -= 1
            throw APIError.serverError("offline")
        }
        return records
    }

    func createChatProject(
        name: String, summary: String, icon: String?, color: String?, design: ChatProjectDesign?, brief: String?
    ) async throws -> String {
        briefs.append(brief)
        created.append((name, summary, design))
        let id = "project-\(records.count)"
        let project = ChatProject(
            id: id, name: name, summary: summary, instructions: nil, pinned: nil,
            icon: icon, color: color,
            rootPath: root.appendingPathComponent("Chat Projects/Projects/\(id)").path,
            createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: [], design: design
        )
        records.insert(project, at: 0)
        return id
    }

    /// The runtime's refusal of an archive change (the shared space, a design project).
    var archiveRefusal: String?

    func updateChatProject(id: String, fields: [String: Any]) async throws {
        updates.append((id, fields))
        if fields["archived"] != nil, let archiveRefusal { throw APIError.serverError(archiveRefusal) }
        guard let index = records.firstIndex(where: { $0.id == id }) else { return }
        if let archived = fields["archived"] as? Bool {
            records[index].archived = archived ? true : nil
            records[index].archivedAt = archived ? 1_800_000_000 : nil
        }
        if let links = fields["memoryLinks"] as? [String] {
            records[index].memoryLinks = links.filter { $0 != id && $0 != ChatProject.sharedChatId }
        }
        if let pinned = fields["pinned"] as? Bool { records[index].pinned = pinned }
        if let system = fields["designSystem"] { records[index].designSystem = system as? String }
        if let paths = fields["readOnlyPaths"] as? [[String: Any]] {
            records[index].readOnlyPaths = records[index].readOnlyPaths.filter { entry in
                paths.contains { $0["id"] as? String == entry.id }
            }
        }
    }

    func duplicateChatProject(id: String) async throws -> String { id }

    var markViewedError: Error?
    private(set) var viewed: [String] = []

    func markChatProjectViewed(id: String) async throws {
        if let markViewedError { throw markViewedError }
        viewed.append(id)
        guard let index = records.firstIndex(where: { $0.id == id }) else { return }
        records[index].lastViewedAt = 42
    }

    func attachChatProjectDocument(id: String, path: String) async throws {}

    func removeChatProjectDocument(id: String, storedPath: String) async throws {}

    func attachChatProjectReadOnlyPath(id: String, path: String) async throws {
        guard let index = records.firstIndex(where: { $0.id == id }) else { return }
        records[index].readOnlyPaths.append(ChatProjectReadOnlyPath(
            id: UUID().uuidString, label: path, path: path, enabled: true, isDirectory: true, createdAt: 1
        ))
    }

    func rebuildChatProjectIndex() async throws -> Int { records.count }

    var reorderRefusal: String?
    private(set) var orders: [[String]] = []

    func reorderChatProjects(ids: [String]) async throws {
        orders.append(ids)
        if let reorderRefusal { throw APIError.serverError(reorderRefusal) }
        records = ChatProjectStore.placing(ids, in: records)
    }

    func deleteProject(projectId: String, workspaceRoot: String) async throws -> Bool {
        deleteCalls += 1
        try beforeDeleteResponse?()
        if let deleteError { throw deleteError }
        if deleteResult { records.removeAll { $0.id == projectId } }
        return deleteResult
    }
}

/// One chat runtime serves every chat project (R8): its pool slot is the Chat
/// Workspace whatever project it shows, so a project switch never spawns.
@MainActor
final class ChatRuntimePoolTests: XCTestCase {
    func testEveryChatProjectSharesOneRuntimeSlot() {
        let alpha = MokunAppPaths.chatProjectsRootURL.appendingPathComponent("alpha", isDirectory: true)
        let beta = MokunAppPaths.chatProjectsRootURL.appendingPathComponent("beta", isDirectory: true)
        XCTAssertEqual(
            RuntimeManager.poolKey(workspace: alpha, mode: .chat),
            RuntimeManager.poolKey(workspace: beta, mode: .chat)
        )
        XCTAssertEqual(
            RuntimeManager.processWorkspace(for: alpha, mode: .chat).standardizedFileURL.path,
            MokunAppPaths.chatWorkspaceURL.standardizedFileURL.path
        )
        // Code keeps one runtime per repository.
        let repoA = URL(fileURLWithPath: "/tmp/repo-a", isDirectory: true)
        let repoB = URL(fileURLWithPath: "/tmp/repo-b", isDirectory: true)
        XCTAssertNotEqual(
            RuntimeManager.poolKey(workspace: repoA, mode: .code),
            RuntimeManager.poolKey(workspace: repoB, mode: .code)
        )
        XCTAssertEqual(RuntimeManager.processWorkspace(for: repoA, mode: .code), repoA)
    }

    func testNoServedProjectWithoutARunningChatRuntime() {
        let manager = RuntimeManager()
        XCTAssertFalse(manager.servesChatProjects)
        manager.noteServedChatProject(URL(fileURLWithPath: "/tmp/elsewhere"))
        XCTAssertNil(manager.currentWorkspace, "nothing to retarget without a pooled chat runtime")
    }

    func testGoingBackWhileASwitchIsUnderWaySwitchesBack() {
        let first = URL(fileURLWithPath: "/tmp/project-a", isDirectory: true)
        let second = URL(fileURLWithPath: "/tmp/project-b", isDirectory: true)
        // The client still shows the first project, the runtime was already asked for the second.
        XCTAssertTrue(ModeSwitchCoordinator.needsChatSwitch(to: first, serving: true, requested: second))
        XCTAssertFalse(ModeSwitchCoordinator.needsChatSwitch(to: first, serving: true, requested: nil))
        XCTAssertFalse(ModeSwitchCoordinator.needsChatSwitch(to: first, serving: true, requested: first))
        XCTAssertTrue(ModeSwitchCoordinator.needsChatSwitch(to: second, serving: false, requested: second))

        // A, B, A, A: the last click asks again for what is under way and must not supersede it.
        XCTAssertFalse(ModeSwitchCoordinator.repeatsPendingSwitch(to: first, requested: second, servesChat: true))
        XCTAssertTrue(ModeSwitchCoordinator.repeatsPendingSwitch(to: first, requested: first, servesChat: true))
        // Without a chat runtime in front the ask has to start one.
        XCTAssertFalse(ModeSwitchCoordinator.repeatsPendingSwitch(to: first, requested: first, servesChat: false))
    }
}
