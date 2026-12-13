import XCTest
@testable import Mokun

/// A project's working folder on the client: the settings row's model (choose, confirm, clear, refusal), the
/// record and status wire, the chip menu by origin and the overview row. The runtime is a stub; every path is invented.
@MainActor
private final class FolderPortStub: ProjectWorkingFolderSetting {
    var calls: [(id: String, path: String?)] = []
    var result = MokunAPIService.SetChatWorkingFolderResult(success: true, path: nil, error: nil)
    var failure: Error?

    func setChatProjectWorkingFolder(id: String, path: String?) async throws -> MokunAPIService.SetChatWorkingFolderResult {
        calls.append((id, path))
        if let failure { throw failure }
        return result
    }
}

@MainActor
final class ProjectWorkingFolderTests: XCTestCase {
    private let folder = URL(fileURLWithPath: "/Users/alice/Allotment/notes", isDirectory: true)

    private func choose(
        _ model: ProjectWorkingFolderModel, port: FolderPortStub, confirms: Bool = true, refreshed: Counter = Counter()
    ) async -> ProjectWorkingFolderModel.Outcome {
        await model.choose(
            folder, projectId: "garden", port: port,
            confirm: { _ in confirms },
            refresh: { refreshed.count += 1 }
        )
    }

    @MainActor final class Counter { var count = 0 }

    // MARK: The row's model

    func testChoosingAsksFirstThenSendsTheFoldersPathAndRefreshes() async {
        let model = ProjectWorkingFolderModel()
        let port = FolderPortStub()
        let refreshed = Counter()
        let outcome = await choose(model, port: port, refreshed: refreshed)
        XCTAssertEqual(outcome, .set)
        XCTAssertEqual(port.calls.map(\.id), ["garden"])
        XCTAssertEqual(port.calls.first?.path, "/Users/alice/Allotment/notes")
        XCTAssertEqual(refreshed.count, 1)
        XCTAssertNil(model.refusal)
    }

    func testADeclinedConfirmationSendsNothing() async {
        let model = ProjectWorkingFolderModel()
        let port = FolderPortStub()
        let refreshed = Counter()
        let outcome = await choose(model, port: port, confirms: false, refreshed: refreshed)
        XCTAssertEqual(outcome, .declined)
        XCTAssertTrue(port.calls.isEmpty)
        XCTAssertEqual(refreshed.count, 0)
        XCTAssertNil(model.refusal)
    }

    func testARefusalIsShownInTheRuntimesWordsUntilTheNextChangeLands() async {
        let model = ProjectWorkingFolderModel()
        let port = FolderPortStub()
        port.result = .init(success: false, path: nil, error: "That folder holds Mokun's own data.")
        let refreshed = Counter()
        let outcome = await choose(model, port: port, refreshed: refreshed)
        XCTAssertEqual(outcome, .refused("That folder holds Mokun's own data."))
        XCTAssertEqual(model.refusal, "That folder holds Mokun's own data.")
        XCTAssertEqual(refreshed.count, 0)

        port.result = .init(success: true, path: "/Users/alice/Allotment/notes", error: nil)
        _ = await choose(model, port: port, refreshed: refreshed)
        XCTAssertNil(model.refusal)
        XCTAssertEqual(refreshed.count, 1)
    }

    func testARefusalWithoutTextStillSaysSomething() async {
        let model = ProjectWorkingFolderModel()
        let port = FolderPortStub()
        port.result = .init(success: false, path: nil, error: nil)
        _ = await choose(model, port: port)
        XCTAssertEqual(model.refusal?.isEmpty, false)
    }

    func testAFailedCallIsTheRefusalToo() async {
        let model = ProjectWorkingFolderModel()
        let port = FolderPortStub()
        port.failure = APIError.outcomeUnknown("slow")
        let outcome = await choose(model, port: port)
        guard case .refused(let text) = outcome else { return XCTFail("expected a refusal, got \(outcome)") }
        XCTAssertEqual(model.refusal, text)
    }

    func testRemovingSendsNilAndRefreshes() async {
        let model = ProjectWorkingFolderModel()
        let port = FolderPortStub()
        let refreshed = Counter()
        let outcome = await model.clear(projectId: "garden", port: port, refresh: { refreshed.count += 1 })
        XCTAssertEqual(outcome, .cleared)
        XCTAssertEqual(port.calls.count, 1)
        XCTAssertNil(port.calls.first?.path)
        XCTAssertEqual(refreshed.count, 1)
    }

    // MARK: Wire

    func testTheProjectRecordCarriesItsWorkingFolder() throws {
        let json = """
        {"id":"garden","name":"Garden","rootPath":"/p/garden","documents":[],"readOnlyPaths":[],
         "workingFolder":{"path":"/Users/alice/Allotment/notes","label":"notes","createdAt":1700000000000}}
        """
        let project = try JSONDecoder().decode(ChatProject.self, from: Data(json.utf8))
        XCTAssertEqual(project.workingFolder?.path, "/Users/alice/Allotment/notes")
        XCTAssertEqual(project.workingFolder?.name, "notes")
        let none = try JSONDecoder().decode(
            ChatProject.self, from: Data(#"{"id":"b","name":"B","rootPath":"/p/b","documents":[],"readOnlyPaths":[]}"#.utf8)
        )
        XCTAssertNil(none.workingFolder)
    }

    func testTheStatusSaysWhoseFolderItIs() {
        XCTAssertEqual(WorkingFolderStatus.parse(["root": "/r", "origin": "project"]).origin, .project)
        XCTAssertEqual(WorkingFolderStatus.parse(["root": "/r", "origin": "chat"]).origin, .chat)
        XCTAssertNil(WorkingFolderStatus.parse(["root": "/r"]).origin)
        XCTAssertNil(WorkingFolderStatus.parse(["root": "/r", "origin": "elsewhere"]).origin)
    }

    // MARK: The chip's menu

    func testAProjectFolderOffersAnotherFolderAndProjectSettingsButNoRemoval() {
        XCTAssertEqual(
            ComposerFolderMenu.items(origin: .project, hasProject: true, projectHasFolder: true),
            [.useAnotherForChat, .indexDetails, .openProjectSettings]
        )
    }

    func testAChatsOwnFolderKeepsChangeIndexAndRemove() {
        XCTAssertEqual(
            ComposerFolderMenu.items(origin: .chat, hasProject: true, projectHasFolder: false),
            [.change, .indexDetails, .remove(fallsBackToProjectFolder: false)]
        )
    }

    func testRemovingTheChatsOwnFolderSaysItFallsBackWhenTheProjectHasOne() {
        XCTAssertEqual(
            ComposerFolderMenu.items(origin: .chat, hasProject: true, projectHasFolder: true).last,
            .remove(fallsBackToProjectFolder: true)
        )
        // The shared space has no project folder to fall back to.
        XCTAssertEqual(
            ComposerFolderMenu.items(origin: .chat, hasProject: false, projectHasFolder: true).last,
            .remove(fallsBackToProjectFolder: false)
        )
    }

    func testWithoutAnAnswerTheFolderReadsAsTheChatsOwn() {
        XCTAssertEqual(
            ComposerFolderMenu.items(origin: nil, hasProject: false, projectHasFolder: false),
            [.change, .indexDetails, .remove(fallsBackToProjectFolder: false)]
        )
    }

    // MARK: Overview

    func testTheOverviewNamesTheFolderOrNothing() throws {
        var project = try JSONDecoder().decode(
            ChatProject.self, from: Data(#"{"id":"g","name":"G","rootPath":"/p/g","documents":[],"readOnlyPaths":[]}"#.utf8)
        )
        let bare = ProjectHomeGlance(project: project, instructions: "", memoryCount: nil, indexStatus: nil, libraryEntries: [])
        XCTAssertNil(bare.workingFolderName)
        project.workingFolder = ChatProjectWorkingFolder(path: "/Users/alice/Allotment/notes")
        let named = ProjectHomeGlance(project: project, instructions: "", memoryCount: nil, indexStatus: nil, libraryEntries: [])
        XCTAssertEqual(named.workingFolderName, "notes")
    }
}
