import XCTest
@testable import MokunCompanion

/// What an artefact is shared as, what the shared file is called, and how a refused export reads.
final class CompanionArtifactSharingTests: XCTestCase {
    func testAPageSharesAsAnExportAndAnyOtherFileAsItIs() {
        XCTAssertEqual(ArtifactSharePolicy.formats(path: "artifacts/landing/index.html"), [.page, .pdf, .image])
        XCTAssertEqual(ArtifactSharePolicy.formats(path: "library/deck/Deck.HTM"), [.page, .pdf, .image])
        for path in ["uploads/brief.pdf", "artifacts/logo.svg", "skill_output/report.docx", "artifacts/notes.md"] {
            XCTAssertEqual(ArtifactSharePolicy.formats(path: path), [.file], path)
        }
    }

    func testSlidesAreOfferedOnlyWhereTheRuntimeListsThem() {
        let page = "artifacts/pitch/index.html"
        XCTAssertEqual(ArtifactSharePolicy.formats(path: page, offered: ["pdf", "png", "html", "zip"]), [.page, .pdf, .image])
        XCTAssertEqual(
            ArtifactSharePolicy.formats(path: page, offered: ["pdf", "png", "html", "zip", "pptx", "pptx_image"]),
            [.page, .pdf, .image, .slides])
        XCTAssertEqual(ArtifactSharePolicy.formats(path: "uploads/a.pdf", offered: ["pptx"]), [.file])
    }

    func testTheExportQueryNamesTheRuntimesFormats() {
        XCTAssertEqual([ArtifactShareFormat.file, .page, .pdf, .image, .slides].map(\.export), [nil, "html", "pdf", "png", "pptx"])
    }

    func testTheSharedFileKeepsTheRealNameWithTheExportsExtension() {
        XCTAssertEqual(ArtifactSharePolicy.fileName(for: .file, original: "brief v2.pdf"), "brief v2.pdf")
        XCTAssertEqual(ArtifactSharePolicy.fileName(for: .pdf, original: "landing.html"), "landing.pdf")
        XCTAssertEqual(ArtifactSharePolicy.fileName(for: .image, original: "landing.html"), "landing.png")
        XCTAssertEqual(ArtifactSharePolicy.fileName(for: .page, original: "landing.html"), "landing.html")
        XCTAssertEqual(ArtifactSharePolicy.fileName(for: .slides, original: "pitch.deck.html"), "pitch.deck.pptx")
        XCTAssertEqual(ArtifactSharePolicy.fileName(for: .file, original: "a/b.txt"), "a_b.txt")
    }

    func testATargetNamesItsFileAndItsFormats() {
        let target = ArtifactShareTarget(sessionId: "s1", path: "artifacts/trip/plan.html", offeredExports: ["pptx"])
        XCTAssertEqual(target.name, "plan.html")
        XCTAssertEqual(target.formats, [.page, .pdf, .image, .slides])
    }

    func testARefusedExportShowsTheRuntimesText() {
        let body = Data(#"{"error":"Chrome is not available to render this page"}"#.utf8)
        XCTAssertEqual(
            ArtifactFileDownloader.Failure.of(status: 500, body: body).errorDescription,
            "Chrome is not available to render this page")
        XCTAssertEqual(
            ArtifactFileDownloader.Failure.of(status: 404, body: Data("{}".utf8)).errorDescription,
            ArtifactFileDownloader.Failure.http(404).errorDescription)
        XCTAssertEqual(
            ArtifactFileDownloader.Failure.of(status: 502, body: nil).errorDescription,
            ArtifactFileDownloader.Failure.http(502).errorDescription)
    }

    func testAUnitsExportsReachItsPages() throws {
        let reply = Data(#"""
        {"result":{"success":true,"units":[{"sessionId":"s1","unit":"artifacts/pitch","modifiedAt":1,
          "pages":[{"ref":"artifacts/pitch/index.html","title":"Pitch","modifiedAt":1}],
          "exports":["pdf","png","html","zip","pptx"]}]}}
        """#.utf8)
        let units = try XCTUnwrap(DesignListing.decodeUnits(reply: reply))
        let page = try XCTUnwrap(DesignListing.pages(of: units).first)
        XCTAssertTrue(page.isDeck)
        XCTAssertEqual(page.exports, ["pdf", "png", "html", "zip", "pptx"])
        XCTAssertEqual(
            ArtifactShareTarget(sessionId: page.sessionId, path: page.page.ref, offeredExports: page.exports).formats,
            [.page, .pdf, .image, .slides])
    }
}

final class ArtifactPagePhaseTests: XCTestCase {
    func testARefusedFileIsUnavailableAndAServerErrorMayBeRetried() {
        XCTAssertEqual(ArtifactPagePhase.refusal(status: 404), .unavailable)
        XCTAssertEqual(ArtifactPagePhase.refusal(status: 403), .unavailable)
        XCTAssertEqual(ArtifactPagePhase.refusal(status: 502), .failed)
        XCTAssertNil(ArtifactPagePhase.refusal(status: 200))
        XCTAssertNil(ArtifactPagePhase.refusal(status: 304))
    }
}
