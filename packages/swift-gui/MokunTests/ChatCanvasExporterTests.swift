import XCTest
@testable import Mokun

/// Export from the chat Canvas: the same run as the Design tab's Share panel,
/// confirmed or failed only while the Canvas still shows the exported page.
@MainActor
final class ChatCanvasExporterTests: XCTestCase {
    private let page = DesignActionTarget(sessionId: "s1", ref: "artifacts/deck/index.html")

    private func target() -> URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("mokun-canvas-export-\(UUID().uuidString).pptx")
    }

    func testASavedExportIsConfirmedWithTheRuntimesNoteWhileThePageIsShown() async throws {
        let client = DesignClientFake()
        client.exportNote = "Kept as pictures, not editable: slide 3"
        let out = target()
        defer { try? FileManager.default.removeItem(at: out) }
        let exporter = ChatCanvasExporter()
        exporter.shown = page
        exporter.chooseSaveURL = { name in
            XCTAssertEqual(name, "index.pptx")
            return out
        }
        exporter.export(.pptx, of: page, device: "fit", using: client)
        await waitUntil { exporter.notice != nil }
        XCTAssertEqual(client.exports.first?.format, .pptx)
        XCTAssertTrue(exporter.notice?.text.contains(out.lastPathComponent) == true)
        XCTAssertTrue(exporter.notice?.text.contains(" · ") == true, "the note follows the saved line")
        XCTAssertEqual(exporter.notice?.reveal, out)
        XCTAssertFalse(exporter.isExporting)
        XCTAssertNil(exporter.progressText)
    }

    func testTheConfirmationOfAnotherPageIsDroppedButTheFileIsSaved() async throws {
        let client = DesignClientFake()
        let out = target()
        defer { try? FileManager.default.removeItem(at: out) }
        let exporter = ChatCanvasExporter()
        exporter.shown = page
        exporter.chooseSaveURL = { _ in
            // The reader moved on while the save panel was up.
            exporter.shown = DesignActionTarget(sessionId: "s1", ref: "artifacts/other/index.html")
            return out
        }
        exporter.export(.pptx, of: page, device: "fit", using: client)
        await waitUntil { !exporter.isExporting }
        XCTAssertTrue(FileManager.default.fileExists(atPath: out.path))
        XCTAssertNil(exporter.notice)
        XCTAssertNil(exporter.error)
    }

    func testOneExportRunsAtATimeAndAPageThatIsNotShownStartsNone() async {
        let client = DesignClientFake()
        let out = target()
        defer { try? FileManager.default.removeItem(at: out) }
        let exporter = ChatCanvasExporter()
        exporter.shown = page
        exporter.chooseSaveURL = { _ in
            for _ in 0..<10 { await Task.yield() }
            return out
        }
        exporter.export(.pptx, of: DesignActionTarget(sessionId: "s1", ref: "artifacts/other/index.html"), device: "fit", using: client)
        XCTAssertFalse(exporter.isExporting, "the Canvas shows another page")
        exporter.export(.pptx, of: page, device: "fit", using: client)
        exporter.export(.pdf, of: page, device: "fit", using: client)
        XCTAssertTrue(exporter.isExporting)
        await waitUntil { !exporter.isExporting }
        XCTAssertEqual(client.exports.map(\.format), [.pptx])
    }

    func testCancellingBeforeTheRuntimeIsAskedExportsNothing() async {
        let client = DesignClientFake()
        let exporter = ChatCanvasExporter()
        exporter.shown = page
        exporter.chooseSaveURL = { _ in
            for _ in 0..<1000 { await Task.yield() }
            return FileManager.default.temporaryDirectory.appendingPathComponent("never-\(UUID().uuidString).pdf")
        }
        exporter.export(.pdf, of: page, device: "fit", using: client)
        exporter.cancel()
        await waitUntil { !exporter.isExporting }
        XCTAssertTrue(client.exports.isEmpty)
        XCTAssertNil(exporter.error)
    }

    func testTheProgressLineNamesTheFormatAndARecordingsLength() {
        XCTAssertEqual(
            DesignExportRun.progressText(format: .pdf, duration: nil),
            String(localized: "Exporting \(DesignExportFormat.pdf.label)…")
        )
        XCTAssertEqual(
            DesignExportRun.progressText(format: .mp4, duration: .seconds10),
            String(localized: "Recording \(DesignExportFormat.mp4.label) · \(10) s…")
        )
        XCTAssertEqual(
            DesignExportRun.progressText(format: .gif, duration: .auto),
            String(localized: "Recording \(DesignExportFormat.gif.label)…")
        )
    }
}
