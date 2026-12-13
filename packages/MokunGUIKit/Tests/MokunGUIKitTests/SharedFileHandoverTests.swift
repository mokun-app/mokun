import UniformTypeIdentifiers
import XCTest
@testable import MokunGUIKit

final class SharedFileHandoverTests: XCTestCase {
    private var inbox: URL!

    override func setUpWithError() throws {
        inbox = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-share-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: inbox)
    }

    func testABatchIsReadBackByItsIdAndListsItsFiles() throws {
        let batch = try SharedFileHandover.newBatch(in: inbox)
        try Data("a".utf8).write(to: batch.folder.appendingPathComponent("b-report.pdf"))
        try Data("b".utf8).write(to: batch.folder.appendingPathComponent("a-photo.jpg"))
        try FileManager.default.createDirectory(at: batch.folder.appendingPathComponent("nested"), withIntermediateDirectories: true)

        let folder = try XCTUnwrap(SharedFileHandover.batchFolder(id: batch.id, in: inbox))
        XCTAssertEqual(folder.standardizedFileURL, batch.folder.standardizedFileURL)
        XCTAssertEqual(SharedFileHandover.files(in: folder).map(\.lastPathComponent), ["a-photo.jpg", "b-report.pdf"])
    }

    /// Any app can open the share link: an id that is no UUID never names a folder.
    func testACraftedBatchIdNamesNoFolder() {
        for id in ["../../Documents", "", "share-inbox", "/etc", "1234"] {
            XCTAssertNil(SharedFileHandover.batchFolder(id: id, in: inbox), id)
        }
    }

    func testSweepRemovesOnlyOldBatches() throws {
        let old = try SharedFileHandover.newBatch(in: inbox)
        let fresh = try SharedFileHandover.newBatch(in: inbox)
        try FileManager.default.setAttributes(
            [.creationDate: Date().addingTimeInterval(-3 * 24 * 3600)], ofItemAtPath: old.folder.path)

        SharedFileHandover.sweep(inbox: inbox, olderThan: 24 * 3600)
        XCTAssertFalse(FileManager.default.fileExists(atPath: old.folder.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: fresh.folder.path))
    }

    func testFileNamesKeepTheirOwnExtensionOrTakeTheTypes() {
        XCTAssertEqual(SharedFileHandover.fileName(suggested: "IMG_0042", type: .jpeg), "IMG_0042.jpeg")
        XCTAssertEqual(SharedFileHandover.fileName(suggested: "Quarterly plan.docx", type: .data), "Quarterly plan.docx")
        XCTAssertEqual(SharedFileHandover.fileName(suggested: "a/b", type: .pdf), "a_b.pdf")
        XCTAssertEqual(SharedFileHandover.fileName(suggested: nil, type: .pdf), "")
    }

    func testASecondFileOfTheSameNameIsNumbered() throws {
        let first = SharedFileHandover.uniqueURL(for: "photo.jpg", in: inbox)
        try Data().write(to: first)
        XCTAssertEqual(SharedFileHandover.uniqueURL(for: "photo.jpg", in: inbox).lastPathComponent, "photo 2.jpg")
    }

    func testProvidersSortIntoFilesLinksAndText() throws {
        let picture = NSItemProvider(item: Data([0xFF, 0xD8]) as NSData, typeIdentifier: UTType.jpeg.identifier)
        XCTAssertEqual(SharedFileHandover.payload(of: picture), .file(.jpeg))

        let doc = inbox.appendingPathComponent("notes.pdf")
        try Data("%PDF".utf8).write(to: doc)
        let file = try XCTUnwrap(NSItemProvider(contentsOf: doc))
        guard case .file(let type) = SharedFileHandover.payload(of: file) else { return XCTFail("a shared file is a file") }
        XCTAssertTrue(type.conforms(to: .pdf))

        let link = NSItemProvider(object: URL(string: "https://example.com/article")! as NSURL)
        XCTAssertEqual(SharedFileHandover.payload(of: link), .webLink)

        let snippet = NSItemProvider(object: "A quoted paragraph" as NSString)
        XCTAssertEqual(SharedFileHandover.payload(of: snippet), .text)
    }
}
