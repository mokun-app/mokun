import XCTest
@testable import Mokun

/// The Code tab's start page: which folder the chip starts at, when sending is on, what the chip's menu lists, and
/// that a failed start keeps the typed text. Names and paths are invented; "exists" is a stand-in for the disk.
@MainActor
final class CodeStartModelTests: XCTestCase {
    private let seedling = "/Users/alice/Developer/seedling"
    private let kiln = "/Users/alice/Developer/kiln"
    private let harbor = "/Users/alice/Developer/harbor"
    private let lantern = "/Users/alice/Developer/lantern"

    private func onDisk(_ paths: String...) -> (String) -> Bool {
        let set = Set(paths)
        return { set.contains($0) }
    }

    // MARK: Prefill

    func testChipStartsAtTheFirstPreferredFolderThatExists() {
        let url = CodeStartModel.prefill(preferred: [nil, seedling, kiln], isFolder: onDisk(seedling, kiln))
        XCTAssertEqual(url?.path, seedling)
    }

    func testAFolderThatNoLongerExistsIsSkippedNotPrefilled() {
        let url = CodeStartModel.prefill(preferred: [seedling, kiln], isFolder: onDisk(kiln))
        XCTAssertEqual(url?.path, kiln)
        XCTAssertNil(CodeStartModel.prefill(preferred: [seedling], isFolder: onDisk()))
    }

    func testNoFolderLeavesTheChipEmpty() {
        let model = CodeStartModel()
        model.configure(preferred: [nil, seedling], recentPaths: [seedling], isFolder: onDisk())
        XCTAssertNil(model.folder)
        XCTAssertTrue(model.recents.isEmpty)
    }

    func testSeedFolderBeatsTheLastUsedOne() {
        let model = CodeStartModel()
        model.configure(preferred: [harbor, seedling], recentPaths: [seedling, harbor], isFolder: onDisk(seedling, harbor))
        XCTAssertEqual(model.folder?.path, harbor)
    }

    // MARK: Recents and the chip menu

    func testRecentsKeepOnlyExistingFoldersOnceAndStopAtTheLimit() {
        let many = (0..<10).map { "/Users/alice/Developer/p\($0)" }
        let all = [seedling, kiln] + many
        let recents = CodeStartModel.existingRecents([seedling, seedling + "/", kiln] + many, isFolder: { Set(all).contains($0) })
        XCTAssertEqual(recents.map(\.path).prefix(2), [seedling, kiln])
        XCTAssertEqual(recents.count, CodeStartModel.recentLimit)
        XCTAssertEqual(Set(recents.map(\.path)).count, recents.count)
    }

    func testMenuListsRecentsThenChooseAndMarksTheCurrentOne() {
        let items = CodeStartModel.menuItems(recents: [URL(fileURLWithPath: seedling), URL(fileURLWithPath: kiln)], current: URL(fileURLWithPath: kiln))
        XCTAssertEqual(items, [
            .folder(URL(fileURLWithPath: seedling), isCurrent: false),
            .folder(URL(fileURLWithPath: kiln), isCurrent: true),
            .choose
        ])
    }

    func testMenuWithoutRecentsIsJustChoose() {
        XCTAssertEqual(CodeStartModel.menuItems(recents: [], current: nil), [.choose])
    }

    func testAChosenFolderOutsideTheRecentsLeadsTheMenu() {
        let items = CodeStartModel.menuItems(recents: [URL(fileURLWithPath: kiln)], current: URL(fileURLWithPath: lantern))
        XCTAssertEqual(items.first, .folder(URL(fileURLWithPath: lantern), isCurrent: true))
        XCTAssertEqual(items.last, .choose)
    }

    // MARK: Sending

    private func request(_ text: String = "Add a dark mode") -> ComposerStartRequest {
        ComposerStartRequest(text: text, attachments: [])
    }

    func testSendingIsOffWithoutAFolderAndSaysWhy() {
        let model = CodeStartModel()
        XCTAssertFalse(model.canSend)
        XCTAssertNotNil(model.sendDisabledReason)
        model.choose(URL(fileURLWithPath: seedling))
        XCTAssertTrue(model.canSend)
        XCTAssertNil(model.sendDisabledReason)
    }

    func testSendHandsFolderAndRequestToTheStart() async {
        let model = CodeStartModel()
        model.choose(URL(fileURLWithPath: seedling))
        var started: (URL, ComposerStartRequest)?
        let sent = await model.send(request()) { folder, request in started = (folder, request) }
        XCTAssertTrue(sent)
        XCTAssertEqual(started?.0.path, seedling)
        XCTAssertEqual(started?.1.text, "Add a dark mode")
        XCTAssertNil(model.error)
        XCTAssertFalse(model.isStarting)
    }

    func testAFailedStartSaysWhyAndCanBeRetried() async {
        let model = CodeStartModel()
        model.choose(URL(fileURLWithPath: seedling))
        let sent = await model.send(request()) { _, _ in throw CodeStartFailure(message: "The folder “seedling” no longer exists.") }
        XCTAssertFalse(sent)
        XCTAssertEqual(model.error, "The folder “seedling” no longer exists.")
        XCTAssertFalse(model.isStarting)
        XCTAssertTrue(model.canSend)
        model.choose(URL(fileURLWithPath: kiln))
        XCTAssertNil(model.error)
    }

    func testSendWithoutAFolderStartsNothing() async {
        let model = CodeStartModel()
        var called = false
        let sent = await model.send(request()) { _, _ in called = true }
        XCTAssertFalse(sent)
        XCTAssertFalse(called)
    }

    // MARK: Page and seed

    func testStartPageShowsOnlyInTheCodeTab() {
        let appState = MokunAppState()
        appState.surfaceMode = .code
        appState.showCodeStart(folder: seedling, draft: "Hello")
        XCTAssertEqual(appState.visibleChatDestination(designTab: false), .codeStart)
        XCTAssertNil(appState.visibleChatDestination(designTab: true))
        appState.surfaceMode = .chat
        XCTAssertNil(appState.visibleChatDestination(designTab: false))
    }

    func testSeedIsTakenOnce() {
        let appState = MokunAppState()
        appState.showCodeStart(folder: seedling, draft: "Hello")
        XCTAssertEqual(appState.takeCodeStartSeed(), CodeStartSeed(folderPath: seedling, draft: "Hello"))
        XCTAssertNil(appState.takeCodeStartSeed())
    }

    func testLeavingTheStartPageClearsOnlyIt() {
        let appState = MokunAppState()
        appState.surfaceMode = .code
        appState.showCodeStart()
        appState.leaveCodeStart()
        XCTAssertNil(appState.chatDestination)
        appState.setChatDestination(.agents)
        appState.leaveCodeStart()
        XCTAssertEqual(appState.chatDestination, .agents)
    }
}
