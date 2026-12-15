import XCTest
@testable import Mokun

@MainActor
final class ToolImagePreviewTests: XCTestCase {
    func testFileURLKeepsAbsoluteAndAnchorsRelativeInTheWorkspace() {
        XCTAssertEqual(
            ToolImagePreviewTarget.fileURL(forPath: "/a/b/c.png", workspaceRoot: "/w")?.path,
            "/a/b/c.png"
        )
        XCTAssertEqual(
            ToolImagePreviewTarget.fileURL(forPath: "shots/../shots/c.png", workspaceRoot: "/w/root")?.path,
            "/w/root/shots/c.png"
        )
        XCTAssertEqual(
            ToolImagePreviewTarget.fileURL(forPath: "file:///a/b%20c.png", workspaceRoot: "")?.path,
            "/a/b c.png"
        )
        XCTAssertNil(ToolImagePreviewTarget.fileURL(forPath: "c.png", workspaceRoot: ""))
        XCTAssertNil(ToolImagePreviewTarget.fileURL(forPath: "../outside/c.png", workspaceRoot: "/w/root"))
        XCTAssertNil(ToolImagePreviewTarget.fileURL(forPath: "shots/../../c.png", workspaceRoot: "/w/root"))
    }

    func testThumbnailIsDownsampledNotUpscaled() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("tip-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let url = dir.appendingPathComponent("wide.png")
        let rep = try XCTUnwrap(NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: 400, pixelsHigh: 200, bitsPerSample: 8,
            samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
            bytesPerRow: 0, bitsPerPixel: 0
        ))
        try XCTUnwrap(rep.representation(using: .png, properties: [:])).write(to: url)

        let small = try XCTUnwrap(LocalImageCache.thumbnail(for: url, maxPixel: 100))
        XCTAssertEqual(small.size.width, 100)
        XCTAssertEqual(small.size.height, 50)
        let large = try XCTUnwrap(LocalImageCache.thumbnail(for: url, maxPixel: 4000))
        XCTAssertEqual(large.size.width, 400)
    }

    func testImageModalIsBareAndUsesTheWindow() {
        XCTAssertFalse(ShellModal.image(path: "/a.png").drawsCard)
        XCTAssertTrue(ShellModal.settings.drawsCard)
        let size = ShellModalMetrics.size(for: .image(path: "/a.png"), window: CGSize(width: 2000, height: 1400))
        XCTAssertEqual(size.width, 2000 - ShellModalMetrics.horizontalMargin * 2)
        XCTAssertEqual(size.height, 1400 - ShellModalMetrics.verticalMargin * 2)
    }
}

extension ToolImagePreviewTests {
    func testThumbnailHugsTheImageAspectWithoutUpscaling() {
        let square = ToolImagePreview.fittedSize(CGSize(width: 1600, height: 1600))
        XCTAssertEqual(square.width, 220, accuracy: 0.01)
        XCTAssertEqual(square.height, 220, accuracy: 0.01)
        let wide = ToolImagePreview.fittedSize(CGSize(width: 1920, height: 1080))
        XCTAssertEqual(wide.width, 391.11, accuracy: 0.01)
        XCTAssertEqual(wide.height, 220, accuracy: 0.01)
        XCTAssertEqual(ToolImagePreview.fittedSize(CGSize(width: 120, height: 80)), CGSize(width: 120, height: 80))
    }
}

extension ToolImagePreviewTests {
    func testCompactThumbnailsFitTheSmallerBounds() {
        let bounds = CGSize(width: 160, height: 120)
        let wide = ToolImagePreview.fittedSize(CGSize(width: 1920, height: 1080), in: bounds)
        XCTAssertEqual(wide.width, 160, accuracy: 0.01)
        XCTAssertEqual(wide.height, 90, accuracy: 0.01)
        XCTAssertEqual(ToolImagePreview.fittedSize(CGSize(width: 80, height: 40), in: bounds), CGSize(width: 80, height: 40))
    }

    func testFactValuesLinkOnlyHttpUrls() {
        let linked = StepDetailText.linked("Open https://example.com/docs now, not mailto:a@b.co or ftp://host/x")
        let links = linked.runs.compactMap(\.link)
        XCTAssertEqual(links, [URL(string: "https://example.com/docs")])
        XCTAssertTrue(StepDetailText.linked("plain value").runs.allSatisfy { $0.link == nil })
    }

    func testRowCapCountsLinesAndWraps() {
        XCTAssertFalse(StepDetailText.exceeds("one\ntwo", rows: 2))
        XCTAssertTrue(StepDetailText.exceeds("one\n\nthree", rows: 2))
        XCTAssertFalse(StepDetailText.exceeds(String(repeating: "x", count: 160), rows: 2))
        XCTAssertTrue(StepDetailText.exceeds(String(repeating: "x", count: 161), rows: 2))
    }
}

