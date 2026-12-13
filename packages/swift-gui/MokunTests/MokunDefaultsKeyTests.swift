import XCTest
@testable import Mokun

final class MokunDefaultsKeyTests: XCTestCase {
    /// A renamed key silently resets that setting for every existing user.
    func testOnDiskKeyNamesStayStable() {
        XCTAssertEqual(MokunDefaultsKey.showTokenCounts, "showTokenCounts")
        XCTAssertEqual(MokunDefaultsKey.chatFontSize, "chatFontSize")
        XCTAssertEqual(MokunDefaultsKey.workspaceEditorWrapLines, "workspaceEditor.wrapLines")
        XCTAssertEqual(MokunDefaultsKey.hotkeyRevision, "mokun.hotkey.revision")
        XCTAssertEqual(MokunDefaultsKey.hotkey("resetTextSize"), "mokun.hotkey.resetTextSize")
        XCTAssertEqual(MokunDefaultsKey.activeChatProjectId, "activeChatProjectId")
        XCTAssertEqual(MokunDefaultsKey.designFolderExpanded, "designFolderExpanded")
        XCTAssertEqual(MokunDefaultsKey.onboardingCompletedVersion, "onboardingCompletedVersion")
        XCTAssertEqual(MokunDefaultsKey.companionAllowNetwork, "companionAllowNetwork")
    }

    func testCompareAddressesAreKeptPerWorkspace() {
        XCTAssertEqual(MokunDefaultsKey.compareAddresses(workspace: "/work/shop"), "mokun.compareAddresses./work/shop")
    }

    func testExplorerExpansionKeepsTheTwoTreesApart() {
        XCTAssertEqual(
            MokunDefaultsKey.explorerExpanded(root: "/p", isWorkingFolder: false),
            "mokun.explorer.expanded./p"
        )
        XCTAssertEqual(
            MokunDefaultsKey.explorerExpanded(root: "/p", isWorkingFolder: true),
            "mokun.explorer.expanded.folder./p"
        )
    }
}
