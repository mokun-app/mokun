import XCTest
@testable import Mokun

/// Files the editor shows through a Canvas renderer instead of calling them binary.
@MainActor
final class EditorFilePreviewTests: XCTestCase {
    private func opened(_ name: String, _ data: Data) async throws -> WorkspaceEditorTab {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        try data.write(to: root.appendingPathComponent(name))
        let store = WorkspaceEditorStore()
        store.openFile(workspaceRoot: root.path, relativePath: name)
        for _ in 0..<200 where store.activeTab?.isLoading != false {
            try await Task.sleep(for: .milliseconds(10))
        }
        return try XCTUnwrap(store.activeTab)
    }

    func testATableOpensRenderedAndSwitchesToCode() async throws {
        let tab = try await opened("rows.csv", Data("a,b\n1,2\n".utf8))
        XCTAssertEqual(tab.viewMode, .preview)
        XCTAssertEqual(tab.availableViewModes, [.preview, .code])
        XCTAssertEqual(tab.kind, .text)
        XCTAssertEqual(tab.fileRenderer, .table)
    }

    func testLongTextIsStillText() async throws {
        let tab = try await opened("rows.txt", Data(String(repeating: "one line\n", count: 300_000).utf8))
        XCTAssertEqual(tab.kind, .text, "2.7 MB of text is under the editor's own limit")
    }

    func testAPdfHasItsViewerOnly() async throws {
        let tab = try await opened("report.pdf", Data([0x25, 0x50, 0x44, 0x46, 0x00]))
        XCTAssertEqual(tab.kind, .document)
        XCTAssertEqual(tab.availableViewModes, [.preview])
        XCTAssertNil(tab.loadError)
        XCTAssertFalse(tab.isEditable)
    }

    func testAnUnknownBinaryKeepsItsNotice() async throws {
        let tab = try await opened("data.bin", Data([0, 1, 2]))
        XCTAssertEqual(tab.kind, .binary)
        XCTAssertNil(tab.fileRenderer)
    }

    func testNotebookBlocksReadWhatTheRuntimeSends() {
        let raw: [[String: Any]] = [
            ["kind": "markdown", "text": "# Tides"], ["kind": "error", "text": "KeyError"],
            ["kind": "image", "mimeType": "image/png", "base64": "iVBORw0K"], ["kind": "later", "text": "x"],
        ]
        XCTAssertEqual(raw.compactMap(NotebookBlock.init).count, 3)
        XCTAssertEqual(NotebookBlock(from: raw[0]), .markdown("# Tides"))
    }
}
