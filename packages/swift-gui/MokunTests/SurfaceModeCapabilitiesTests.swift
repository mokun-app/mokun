import XCTest
import Foundation
@testable import Mokun

final class SurfaceModeCapabilitiesTests: XCTestCase {
    func testCodeModeExposesCodeOnlyCapabilities() {
        let capabilities = MokunSurfaceMode.code.capabilities

        XCTAssertTrue(capabilities.requiresWorkspace)
        XCTAssertTrue(capabilities.showsTerminal)
        XCTAssertTrue(capabilities.showsInspector)
        XCTAssertTrue(capabilities.showsCodeTools)
        XCTAssertTrue(capabilities.showsThinkingControls)
        XCTAssertTrue(capabilities.showsComposerSkillsAndMcp)
        XCTAssertFalse(capabilities.showsChatProjects)
        XCTAssertFalse(capabilities.showsWorkingFolder)
    }

    func testMcpScopeLabelsAreSurfaceInvariant() {
        XCTAssertEqual(SurfaceModeCapabilities.mcpScopeTitle, "This project")
        XCTAssertEqual(SurfaceModeCapabilities.mcpScopeDetail, "This project only")
        XCTAssertEqual(SurfaceModeCapabilities.mcpScopeSystemImage, "folder")
    }

    func testChatModeHidesCodeOnlyCapabilities() {
        let capabilities = MokunSurfaceMode.chat.capabilities

        XCTAssertFalse(capabilities.requiresWorkspace)
        XCTAssertFalse(capabilities.showsTerminal)
        // Inspector is shared, not code-only: chat mode shows it for artifacts /
        // uploads (wired in MokunApp + MokunMenuCommands).
        XCTAssertTrue(capabilities.showsInspector)
        XCTAssertFalse(capabilities.showsCodeTools)
        XCTAssertTrue(capabilities.showsThinkingControls)
        XCTAssertTrue(capabilities.showsComposerSkillsAndMcp)
        XCTAssertTrue(capabilities.showsChatProjects)
        XCTAssertTrue(capabilities.showsWorkingFolder)
        XCTAssertEqual(SurfaceModeCapabilities.mcpGlobalTitle, "All chats")
        XCTAssertEqual(SurfaceModeCapabilities.mcpGlobalDetail, "In every chat and project")
        XCTAssertEqual(SurfaceModeCapabilities.mcpGlobalSystemImage, "globe")
    }

    func testIncognitoEmptyStateStatesThreeFactsInsteadOfStarters() {
        XCTAssertEqual(IncognitoEmptyCopy.facts.count, 3)
        XCTAssertEqual(Set(IncognitoEmptyCopy.facts.map(\.label)).count, 3)
        for fact in IncognitoEmptyCopy.facts {
            XCTAssertNotEqual(fact.label, fact.detail, "the tooltip says more than the label")
        }
    }

    func testEachSurfaceHasThreeStarters() {
        let chat = MokunSurfaceMode.chat.capabilities.emptyStarters
        let code = MokunSurfaceMode.code.capabilities.emptyStarters
        XCTAssertEqual(chat.count, 3)
        XCTAssertEqual(code.count, 3)
        XCTAssertEqual(chat.filter { if case .chooseFile = $0 { return true } else { return false } }.count, 1)
        XCTAssertFalse(code.contains { if case .chooseFile = $0 { return true } else { return false } })
    }

    func testCreatedFileOpensAsPageByExtensionNotByLabel() {
        func file(_ path: String) -> ChatCreatedFile {
            ChatCreatedFile(
                id: path, path: path, displayName: "x", kindLabel: "Seite",
                iconName: "doc", isSkill: false
            )
        }
        XCTAssertTrue(file("/tmp/w/deck.HTML").isHTMLPage)
        XCTAssertTrue(file("/tmp/w/page.xhtml").isHTMLPage)
        XCTAssertFalse(file("/tmp/w/report.pdf").isHTMLPage)
    }
}
