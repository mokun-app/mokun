import XCTest
@testable import Mokun

final class ChatAttachmentSupportTests: XCTestCase {
    private var createdFiles: [URL] = []

    override func tearDown() {
        createdFiles.forEach { try? FileManager.default.removeItem(at: $0) }
        createdFiles = []
        super.tearDown()
    }

    // MARK: - Presentation helpers

    func testLooksLikeImageOnlyPicksThumbnailVersusIcon() {
        XCTAssertTrue(ChatAttachmentSupport.looksLikeImage(URL(fileURLWithPath: "/tmp/screenshot.PNG")))
        XCTAssertTrue(ChatAttachmentSupport.looksLikeImage(URL(fileURLWithPath: "/tmp/photo.HEIC")))
        XCTAssertTrue(ChatAttachmentSupport.looksLikeImage(URL(fileURLWithPath: "/tmp/anim.gif")))
        XCTAssertFalse(ChatAttachmentSupport.looksLikeImage(URL(fileURLWithPath: "/tmp/report.pdf")))
        XCTAssertFalse(ChatAttachmentSupport.looksLikeImage(URL(fileURLWithPath: "/tmp/archive.bin")))
    }

    func testDocumentIconsMatchCommonAttachmentFamilies() {
        XCTAssertEqual(ChatAttachmentSupport.documentIcon(forPath: "/tmp/report.pdf"), "doc.richtext.fill")
        XCTAssertEqual(ChatAttachmentSupport.documentIcon(forPath: "/tmp/slides.pptx"), "play.rectangle.fill")
        XCTAssertEqual(ChatAttachmentSupport.documentIcon(forPath: "/tmp/data.csv"), "tablecells.fill")
        XCTAssertEqual(ChatAttachmentSupport.documentIcon(forPath: "/tmp/config.yaml"), "doc.badge.gearshape.fill")
        XCTAssertEqual(ChatAttachmentSupport.documentIcon(forPath: "/tmp/archive.bin"), "doc.fill")
    }

    func testDocumentIconFallsBackToRuntimeMediaClass() {
        XCTAssertEqual(ChatAttachmentSupport.documentIcon(forPath: "bundle.tar.zst", mediaClass: "archive"), "doc.zipper")
        XCTAssertEqual(ChatAttachmentSupport.documentIcon(forPath: "export", mediaClass: "tabular"), "tablecells.fill")
        // A known extension wins over the class.
        XCTAssertEqual(ChatAttachmentSupport.documentIcon(forPath: "a.pdf", mediaClass: "binary"), "doc.richtext.fill")
    }

    func testPastedLabelsAreHumanAndUniquePerComposer() {
        XCTAssertEqual(
            ChatAttachmentSupport.pastedLabel(fileExtension: "png", isImage: true, existingLabels: []),
            "Pasted image.png"
        )
        XCTAssertEqual(
            ChatAttachmentSupport.pastedLabel(
                fileExtension: "png",
                isImage: true,
                existingLabels: ["Pasted image.png", "Pasted image 2.png"]
            ),
            "Pasted image 3.png"
        )
        XCTAssertEqual(
            ChatAttachmentSupport.pastedLabel(fileExtension: "pdf", isImage: false, existingLabels: ["Pasted image.png"]),
            "Pasted document.pdf"
        )
    }

    func testErrorSummaryCollapsesSeveralRejections() {
        XCTAssertNil(ChatAttachmentSupport.errorSummary([]))
        XCTAssertEqual(ChatAttachmentSupport.errorSummary(["a"]), "a")
        XCTAssertEqual(ChatAttachmentSupport.errorSummary(["a", "b", "c"]), "a (+2 more)")
    }

    // MARK: - File URL admission (no silent drops, no copies)

    func testFileURLsAreSentAsOriginalPathsWithoutCopying() throws {
        let source = try makeFile(named: "kontoauszug-\(UUID().uuidString).csv", contents: "Betrag\n1\n")
        let imported = ChatAttachmentSupport.importFileURLs([source])

        XCTAssertTrue(imported.errors.isEmpty)
        guard case .file(let url, let label, let owned) = imported.candidates.first else {
            return XCTFail("Expected a file candidate")
        }
        XCTAssertEqual(url, source)
        XCTAssertEqual(label, source.lastPathComponent)
        XCTAssertNil(owned, "Original files are not app-owned temp files")
    }

    func testFoldersAndEmptyFilesSurfaceMessages() throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-test-folder-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        createdFiles.append(folder)
        let empty = try makeFile(named: "empty-\(UUID().uuidString).txt", contents: "")
        let missing = FileManager.default.temporaryDirectory.appendingPathComponent("missing-\(UUID().uuidString).pdf")

        let imported = ChatAttachmentSupport.importFileURLs([folder, empty, missing])

        XCTAssertTrue(imported.candidates.isEmpty)
        XCTAssertEqual(imported.errors.count, 3)
        XCTAssertTrue(imported.errors[0].contains("working-folder"), imported.errors[0])
        XCTAssertTrue(imported.errors[1].contains("empty"), imported.errors[1])
        XCTAssertTrue(imported.errors[2].contains("could not be read"), imported.errors[2])
    }

    // MARK: - Pasteboard

    func testFinderDropImportsAllFilesWithOriginalPaths() throws {
        let sources = [
            try makeFile(named: "kontoauszug-\(UUID().uuidString).csv", contents: "Betrag\n1\n"),
            try makeFile(named: "kartenumsatz-\(UUID().uuidString).csv", contents: "Betrag\n2\n")
        ]
        let pasteboard = NSPasteboard.withUniqueName()
        defer { pasteboard.releaseGlobally() }
        let filenamesType = NSPasteboard.PasteboardType("NSFilenamesPboardType")
        pasteboard.declareTypes([filenamesType], owner: nil)
        pasteboard.setPropertyList(sources.map(\.path), forType: filenamesType)

        XCTAssertTrue(ChatAttachmentSupport.pasteboardHasAttachableContent(pasteboard))
        let imported = ChatAttachmentSupport.collectImports(from: pasteboard)
        let paths = imported.candidates.compactMap { candidate -> String? in
            guard case .file(let url, _, _) = candidate else { return nil }
            return url.standardizedFileURL.path
        }
        XCTAssertEqual(paths, sources.map(\.standardizedFileURL.path))
    }

    func testFinderFolderDropIsRejectedWithWorkingFolderHint() throws {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-drop-folder-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        createdFiles.append(folder)
        let pasteboard = NSPasteboard.withUniqueName()
        defer { pasteboard.releaseGlobally() }
        pasteboard.declareTypes([.fileURL], owner: nil)
        pasteboard.setString(folder.absoluteString, forType: .fileURL)

        let imported = ChatAttachmentSupport.collectImports(from: pasteboard)
        XCTAssertTrue(imported.candidates.isEmpty)
        XCTAssertEqual(imported.errors.count, 1)
        XCTAssertTrue(imported.errors[0].contains("working-folder"))
    }

    func testRawImageDataIsCollectedAsPastedBytesWithPreview() throws {
        let pasteboard = NSPasteboard.withUniqueName()
        defer { pasteboard.releaseGlobally() }
        let tiff = try XCTUnwrap(solidImage(.red).tiffRepresentation)
        pasteboard.declareTypes([.tiff], owner: nil)
        pasteboard.setData(tiff, forType: .tiff)

        XCTAssertTrue(ChatAttachmentSupport.shouldHandlePasteAsAttachment(pasteboard))
        let imported = ChatAttachmentSupport.collectImports(from: pasteboard)
        guard case .pastedData(let data, let ext, let preview) = imported.candidates.first else {
            return XCTFail("Expected pasted image bytes")
        }
        XCTAssertEqual(ext, "png", "TIFF is re-encoded as PNG")
        XCTAssertFalse(data.isEmpty)
        XCTAssertNotNil(preview)
    }

    func testUndecodableImageDataSurfacesAnError() {
        let pasteboard = NSPasteboard.withUniqueName()
        defer { pasteboard.releaseGlobally() }
        pasteboard.declareTypes([.png], owner: nil)
        pasteboard.setData(Data("not a png".utf8), forType: .png)

        let imported = ChatAttachmentSupport.collectImports(from: pasteboard)
        XCTAssertTrue(imported.candidates.isEmpty)
        XCTAssertEqual(imported.errors.count, 1)
    }

    func testEveryClipboardImageItemIsImported() throws {
        let pasteboard = NSPasteboard.withUniqueName()
        defer { pasteboard.releaseGlobally() }
        let items = try [NSColor.red, NSColor.blue].map { color -> NSPasteboardItem in
            let item = NSPasteboardItem()
            item.setData(try XCTUnwrap(solidImage(color).tiffRepresentation), forType: .tiff)
            return item
        }
        pasteboard.clearContents()
        pasteboard.writeObjects(items)

        XCTAssertEqual(ChatAttachmentSupport.collectImports(from: pasteboard).candidates.count, 2)
    }

    func testPlainTextPasteDoesNotCreateRtfAttachment() {
        let pasteboard = NSPasteboard.withUniqueName()
        defer { pasteboard.releaseGlobally() }
        pasteboard.declareTypes([.string, .rtf], owner: nil)
        pasteboard.setString("Hello from the clipboard", forType: .string)
        pasteboard.setData(Data("{\\rtf1\\ansi Hello from the clipboard}".utf8), forType: .rtf)

        XCTAssertFalse(ChatAttachmentSupport.shouldHandlePasteAsAttachment(pasteboard))
        XCTAssertFalse(ChatAttachmentSupport.pasteboardHasAttachableContent(pasteboard))
        XCTAssertTrue(ChatAttachmentSupport.collectImports(from: pasteboard).candidates.isEmpty)
    }

    func testPlainTextWithImageStillAttachesImage() throws {
        let pasteboard = NSPasteboard.withUniqueName()
        defer { pasteboard.releaseGlobally() }
        pasteboard.declareTypes([.string, .tiff], owner: nil)
        pasteboard.setString("caption text", forType: .string)
        pasteboard.setData(try XCTUnwrap(solidImage(.blue).tiffRepresentation), forType: .tiff)

        XCTAssertTrue(ChatAttachmentSupport.shouldHandlePasteAsAttachment(pasteboard))
        guard case .pastedData = ChatAttachmentSupport.collectImports(from: pasteboard).candidates.first else {
            return XCTFail("Expected image import when clipboard also contains text")
        }
    }

    func testRawPDFDataIsKeptAsADocumentNotRasterized() {
        let pasteboard = NSPasteboard.withUniqueName()
        defer { pasteboard.releaseGlobally() }
        pasteboard.declareTypes([.pdf], owner: nil)
        pasteboard.setData(Data("%PDF-1.4\n%%EOF\n".utf8), forType: .pdf)

        guard case .pastedData(_, let ext, let preview) = ChatAttachmentSupport.collectImports(from: pasteboard).candidates.first else {
            return XCTFail("Expected pasted PDF bytes")
        }
        XCTAssertEqual(ext, "pdf")
        XCTAssertNil(preview)
    }

    // MARK: - App-owned temp files

    func testPastedDataTempFileIsRemovedAfterAttach() throws {
        let url = try ChatAttachmentSupport.writePastedData(Data("x".utf8), fileExtension: "png")
        XCTAssertTrue(FileManager.default.fileExists(atPath: url.path))
        ChatAttachmentSupport.removeOwnedTemporaryFile(url)
        XCTAssertFalse(FileManager.default.fileExists(atPath: url.path))
    }

    func testReceivedPromiseDirectoryIsRemovedOnceEmpty() throws {
        let dir = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-drop-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let file = dir.appendingPathComponent("mail.pdf")
        try Data("x".utf8).write(to: file)

        ChatAttachmentSupport.removeOwnedTemporaryFile(file)
        XCTAssertFalse(FileManager.default.fileExists(atPath: dir.path))
    }

    func testLargePlainTextPasteStaysInTheComposer() {
        let pasteboard = NSPasteboard.withUniqueName()
        defer { pasteboard.releaseGlobally() }
        let text = String(repeating: "let row = 1\n", count: 400)
        pasteboard.declareTypes([.string, .rtf], owner: nil)
        pasteboard.setString(text, forType: .string)
        pasteboard.setData(Data("{\\rtf1\\ansi rows}".utf8), forType: .rtf)

        XCTAssertFalse(ChatAttachmentSupport.shouldHandlePasteAsAttachment(pasteboard))
        XCTAssertTrue(ChatAttachmentSupport.collectImports(from: pasteboard).isEmpty)
    }

    // MARK: - Helpers

    private func makeFile(named name: String, contents: String) throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        try Data(contents.utf8).write(to: url)
        createdFiles.append(url)
        return url
    }

    private func solidImage(_ color: NSColor) -> NSImage {
        let image = NSImage(size: NSSize(width: 8, height: 8))
        image.lockFocus()
        color.setFill()
        NSRect(x: 0, y: 0, width: 8, height: 8).fill()
        image.unlockFocus()
        return image
    }
}
