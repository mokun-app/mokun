import XCTest
@testable import Mokun

@MainActor
private final class FakePreviewRenderer: DocumentPreviewRendering {
    var result: Result<DocumentPreviewPDF, Error>
    var requested: [String] = []

    init(_ result: Result<DocumentPreviewPDF, Error>) {
        self.result = result
    }

    func renderDocumentPreview(path: String) async throws -> DocumentPreviewPDF {
        requested.append(path)
        return try result.get()
    }
}

@MainActor
final class DocumentPreviewLoaderTests: XCTestCase {
    func testCaptionNamesPagesAndRenderer() {
        let url = URL(fileURLWithPath: "/tmp/a.pdf")
        XCTAssertEqual(DocumentPreviewLoader.caption(for: .init(pdfURL: url, engine: "quicklook", pages: 3)), "3 pages · Quick Look")
        XCTAssertEqual(DocumentPreviewLoader.caption(for: .init(pdfURL: url, engine: "libreoffice", pages: 1)), "1 page · LibreOffice")
        XCTAssertEqual(DocumentPreviewLoader.caption(for: .init(pdfURL: url, engine: "twin", pages: nil)), "Mokun layout")
    }

    func testLoadsTheRenderedPDFOrTheRuntimeError() async throws {
        let preview = DocumentPreviewPDF(pdfURL: URL(fileURLWithPath: "/tmp/deck.pdf"), engine: "quicklook", pages: 8)
        let renderer = FakePreviewRenderer(.success(preview))
        let loader = DocumentPreviewLoader()
        loader.load(path: "/Users/me/Deck.pptx", renderer: renderer)
        XCTAssertEqual(loader.phase, .loading)
        await waitUntil("loader.phase != .loading") { loader.phase != .loading }
        XCTAssertEqual(loader.phase, .ready(preview))
        XCTAssertEqual(renderer.requested, ["/Users/me/Deck.pptx"])

        renderer.result = .failure(APIError.serverError("No renderer for this file here (tried: LibreOffice (not installed))."))
        loader.load(path: "/Users/me/Plan.xlsx", renderer: renderer)
        await waitUntil("loader.phase != .loading") { loader.phase != .loading }
        guard case .failed(let message) = loader.phase else { return XCTFail("expected a failure, got \(loader.phase)") }
        XCTAssertTrue(message.contains("No renderer"), message)
    }
}
