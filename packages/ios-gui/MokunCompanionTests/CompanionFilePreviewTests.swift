import XCTest
@testable import MokunCompanion

/// How the phone previews a chat's file: which view a path gets, where a link or a changed file's path
/// resolves, and that a markdown image becomes its own block.
@MainActor
final class CompanionFilePreviewTests: XCTestCase {
    func testPreviewKindFollowsTheSharedRendererTable() {
        let expected: [String: ArtifactPreviewKind] = [
            "artifacts/dashboard.html": .web,
            "artifacts/logo.svg": .web,
            "artifacts/notes.md": .markdown,
            "library/README.markdown": .markdown,
            "artifacts/analysis.py": .text,
            "artifacts/config.yaml": .text,
            "artifacts/server.log": .text,
            "artifacts/data.json": .text,
            "artifacts/report.pdf": .quickLook,
            "skill_output/deck.PPTX": .quickLook,
            "artifacts/budget.xlsx": .quickLook,
            "artifacts/chart.png": .quickLook,
            "uploads/photo.heic": .quickLook,
            "artifacts/clip.mov": .quickLook,
            "uploads/Meeting.M4A": .quickLook,
            "artifacts/archive.zip": .quickLook
        ]
        for (path, kind) in expected {
            XCTAssertEqual(ArtifactPreviewKind.forPath(path), kind, path)
        }
    }

    func testOnlyPagesStreamTheRouteAndOnlyMarkdownAndTextReadCharacters() {
        XCTAssertFalse(ArtifactPreviewKind.web.readsLocalCopy)
        XCTAssertTrue(ArtifactPreviewKind.quickLook.readsLocalCopy)
        XCTAssertTrue(ArtifactPreviewKind.markdown.readsText)
        XCTAssertTrue(ArtifactPreviewKind.text.readsText)
        XCTAssertFalse(ArtifactPreviewKind.quickLook.readsText)
    }

    // MARK: - Chat file links: `chatFile` of `contracts/content-link-policy.json`

    private struct Contract: Decodable {
        struct RefFor: Decodable { let name: String; let url: String; let base: String; let expected: String? }
        struct RefPath: Decodable { let name: String; let path: String; let base: String; let expected: String? }
        struct RefAddress: Decodable { let name: String; let address: String; let base: String; let expected: String? }
        struct Named: Decodable { let name: String; let ref: String; let expected: Bool }
        struct Folder: Decodable { let name: String; let ref: String; let expected: String }
        struct ChatBase: Decodable { let name: String; let isCode: Bool; let workspaceRoot: String?; let expected: String }
        struct Link: Decodable { let name: String; let path: String; let expected: String? }
        struct ChatFile: Decodable {
            let refFor: [RefFor]
            let refPath: [RefPath]
            let refAddress: [RefAddress]
            let namesMacPath: [Named]
            let folder: [Folder]
            let chatBase: [ChatBase]
            let link: [Link]
        }
        let chatFile: ChatFile
    }

    private func loadChatFileContract() throws -> Contract.ChatFile {
        // MokunCompanionTests → ios-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/content-link-policy.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url)).chatFile
    }

    func testEveryLinkRefOfTheContract() throws {
        for item in try loadChatFileContract().refFor {
            let url = try XCTUnwrap(URL(string: item.url), item.name)
            XCTAssertEqual(ChatFileLink.ref(for: url, base: item.base), item.expected, item.name)
        }
    }

    func testEveryPathRefOfTheContract() throws {
        for item in try loadChatFileContract().refPath {
            XCTAssertEqual(ChatFileLink.ref(forPath: item.path, base: item.base), item.expected, item.name)
        }
    }

    func testEveryAddressRefOfTheContract() throws {
        for item in try loadChatFileContract().refAddress {
            XCTAssertEqual(ChatFileLink.ref(forAddress: item.address, base: item.base), item.expected, item.name)
        }
    }

    func testEveryMacPathFolderAndBaseOfTheContract() throws {
        let contract = try loadChatFileContract()
        for item in contract.namesMacPath { XCTAssertEqual(ChatFileLink.namesMacPath(item.ref), item.expected, item.name) }
        for item in contract.folder { XCTAssertEqual(ChatFileLink.folder(of: item.ref), item.expected, item.name) }
        for item in contract.chatBase {
            XCTAssertEqual(ChatFileLink.chatBase(isCode: item.isCode, workspaceRoot: item.workspaceRoot), item.expected, item.name)
        }
    }

    func testEveryToolPathLinkOfTheContract() throws {
        for item in try loadChatFileContract().link {
            XCTAssertEqual(ChatFileLink.link(forPath: item.path)?.absoluteString, item.expected, item.name)
        }
    }

    /// A path a tool reported opens the same file through the link route as through its own ref.
    func testAToolPathRoundTripsThroughTheLinkRoute() throws {
        let relative = try XCTUnwrap(ChatFileLink.link(forPath: "src/my view.swift"))
        XCTAssertEqual(ChatFileLink.ref(for: relative, base: "@fs/Users/ada/work"), "@fs/Users/ada/work/src/my view.swift")
        let absolute = try XCTUnwrap(ChatFileLink.link(forPath: "/Users/ada/work/README.md"))
        XCTAssertEqual(ChatFileLink.ref(for: absolute, base: ""), "@fs/Users/ada/work/README.md")
    }

    func testAnImageSplitsItsParagraphIntoBlocks() {
        XCTAssertEqual(
            MarkdownParser.parse("Results:\n![Revenue](charts/rev.png)\nas shown."),
            [.prose("Results:"), .image(alt: "Revenue", url: "charts/rev.png"), .prose("as shown.")])
    }
}
