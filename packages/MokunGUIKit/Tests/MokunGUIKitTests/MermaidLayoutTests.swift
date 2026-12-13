import XCTest
@testable import MokunGUIKit

final class MermaidLayoutTests: XCTestCase {
    private let column = 730.0

    func testNarrowDiagramStaysAtNaturalSize() {
        let layout = MermaidLayout.inline(natural: MermaidSize(width: 560, height: 700), availableWidth: column)
        XCTAssertEqual(layout.scale, 1)
        XCTAssertEqual(layout.renderedSize, MermaidSize(width: 560, height: 700))
        XCTAssertFalse(layout.overflowsHorizontally)
    }

    func testDiagramBetweenFloorAndColumnFitsTheColumn() {
        let layout = MermaidLayout.inline(natural: MermaidSize(width: 820, height: 450), availableWidth: column)
        XCTAssertEqual(layout.scale, column / 820, accuracy: 1e-9)
        XCTAssertEqual(layout.renderedSize.width, column, accuracy: 1e-9)
        XCTAssertFalse(layout.overflowsHorizontally)
    }

    func testFloorKeepsLabelsLegible() {
        XCTAssertEqual(MermaidLayout.inlineScaleFloor, 12.0 / 14.0, accuracy: 1e-12)
        XCTAssertGreaterThanOrEqual(MermaidLayout.diagramFontSize * MermaidLayout.inlineScaleFloor, MermaidLayout.minLegibleLabelSize - 1e-9)
    }

    func testWideSequenceDiagramHitsTheFloorAndPans() {
        let layout = MermaidLayout.inline(natural: MermaidSize(width: 1050, height: 600), availableWidth: column)
        XCTAssertEqual(layout.scale, MermaidLayout.inlineScaleFloor, accuracy: 1e-12)
        XCTAssertEqual(layout.renderedSize.width, 1050 * 12 / 14, accuracy: 1e-9)
        XCTAssertTrue(layout.overflowsHorizontally)
    }

    func testLongChainStaysAtTheFloorWithRenderedHeightScaled() {
        let layout = MermaidLayout.inline(natural: MermaidSize(width: 1846, height: 140), availableWidth: column)
        XCTAssertEqual(layout.scale, MermaidLayout.inlineScaleFloor, accuracy: 1e-12)
        XCTAssertEqual(layout.renderedSize.height, 120, accuracy: 1e-9)
        XCTAssertTrue(layout.overflowsHorizontally)
    }

    func testDiagramJustWideEnoughForTheFloorDoesNotPan() {
        let layout = MermaidLayout.inline(natural: MermaidSize(width: 1000, height: 100), availableWidth: 860)
        XCTAssertEqual(layout.scale, 0.86, accuracy: 1e-9)
        XCTAssertFalse(layout.overflowsHorizontally)
    }

    func testUnmeasuredColumnOrDegenerateSizeKeepsNaturalSize() {
        let natural = MermaidSize(width: 1200, height: 300)
        XCTAssertEqual(MermaidLayout.inline(natural: natural, availableWidth: 0).scale, 1)
        let flat = MermaidSize(width: 0, height: 300)
        XCTAssertEqual(MermaidLayout.inline(natural: flat, availableWidth: column).scale, 1)
    }

    // MARK: - Height

    func testShortContentIsNeverClipped() {
        let result = MermaidLayout.height(contentHeight: 400, viewportHeight: 800, isExpanded: false)
        XCTAssertEqual(result, MermaidBlockHeight(height: 400, isClipped: false, canToggle: false))
    }

    func testTallContentClipsAtSeventyPercentOfTheViewport() {
        let result = MermaidLayout.height(contentHeight: 1000, viewportHeight: 800, isExpanded: false)
        XCTAssertEqual(result.height, 560, accuracy: 1e-9)
        XCTAssertTrue(result.isClipped)
        XCTAssertTrue(result.canToggle)
    }

    func testExpandedTallContentShowsEverythingAndKeepsTheToggle() {
        let result = MermaidLayout.height(contentHeight: 1000, viewportHeight: 800, isExpanded: true)
        XCTAssertEqual(result, MermaidBlockHeight(height: 1000, isClipped: false, canToggle: true))
    }

    func testUnmeasuredViewportAppliesNoCap() {
        let result = MermaidLayout.height(contentHeight: 5000, viewportHeight: 0, isExpanded: false)
        XCTAssertEqual(result, MermaidBlockHeight(height: 5000, isClipped: false, canToggle: false))
    }

    func testEdgeFadeFollowsTheHiddenSides() {
        XCTAssertEqual(MermaidLayout.edgeFade(offset: 0, viewportWidth: 700, contentWidth: 800),
                       MermaidEdgeFade(leading: false, trailing: true))
        XCTAssertEqual(MermaidLayout.edgeFade(offset: 50, viewportWidth: 700, contentWidth: 800),
                       MermaidEdgeFade(leading: true, trailing: true))
        XCTAssertEqual(MermaidLayout.edgeFade(offset: 100, viewportWidth: 700, contentWidth: 800),
                       MermaidEdgeFade(leading: true, trailing: false))
        XCTAssertEqual(MermaidLayout.edgeFade(offset: 0, viewportWidth: 700, contentWidth: 700),
                       MermaidEdgeFade(leading: false, trailing: false))
    }

    // MARK: - Viewer

    func testViewerFitUsesTheTighterAxis() {
        let natural = MermaidSize(width: 1000, height: 2000)
        let available = MermaidSize(width: 1200, height: 800)
        XCTAssertEqual(MermaidLayout.viewerFit(natural: natural, available: available), 0.4, accuracy: 1e-9)
    }

    func testViewerFitNeverMagnifiesPastTwo() {
        let natural = MermaidSize(width: 100, height: 50)
        let available = MermaidSize(width: 1200, height: 800)
        XCTAssertEqual(MermaidLayout.viewerFit(natural: natural, available: available), 2)
    }

    func testViewerFitOfAHugeDiagramStopsAtTheMinimumZoom() {
        let natural = MermaidSize(width: 20_000, height: 100)
        let available = MermaidSize(width: 1000, height: 800)
        XCTAssertEqual(MermaidLayout.viewerFit(natural: natural, available: available), 0.2)
    }

    func testZoomIsClampedToTheRange() {
        XCTAssertEqual(MermaidLayout.clampZoom(0.01), 0.2)
        XCTAssertEqual(MermaidLayout.clampZoom(12), 6)
        XCTAssertEqual(MermaidLayout.clampZoom(1.5), 1.5)
        XCTAssertEqual(MermaidLayout.clampZoom(.nan), 1)
    }

    func testSteppedZoomStopsAtTheEnds() {
        XCTAssertEqual(MermaidLayout.steppedZoom(from: 1, direction: 1), 1.25, accuracy: 1e-9)
        XCTAssertEqual(MermaidLayout.steppedZoom(from: 1, direction: -1), 0.8, accuracy: 1e-9)
        XCTAssertEqual(MermaidLayout.steppedZoom(from: 5.5, direction: 1), 6)
        XCTAssertEqual(MermaidLayout.steppedZoom(from: 0.21, direction: -1), 0.2)
    }

    func testViewerAxisCentresASmallDrawingAndInsetsALargeOne() {
        let small = MermaidLayout.viewerAxis(drawing: 400, viewport: 1000, inset: 24)
        XCTAssertEqual(small, MermaidAxisLayout(documentLength: 1000, origin: 300))
        let large = MermaidLayout.viewerAxis(drawing: 2000, viewport: 1000, inset: 24)
        XCTAssertEqual(large, MermaidAxisLayout(documentLength: 2048, origin: 24))
    }

    func testZoomKeepsTheDiagramPointUnderTheCursor() {
        let natural = 1000.0
        let viewport = 800.0
        let oldAxis = MermaidLayout.viewerAxis(drawing: natural * 1, viewport: viewport, inset: 24)
        let newAxis = MermaidLayout.viewerAxis(drawing: natural * 2, viewport: viewport, inset: 24)
        let offset = MermaidLayout.zoomedOffset(
            offset: 100, anchor: 300, natural: natural,
            old: (1, oldAxis), new: (2, newAxis), viewport: viewport
        )
        let before = (100 + 300 - oldAxis.origin) / 1
        let after = (offset + 300 - newAxis.origin) / 2
        XCTAssertEqual(before, after, accuracy: 1e-9)
    }

    func testZoomOffsetIsClampedToTheDocument() {
        let oldAxis = MermaidLayout.viewerAxis(drawing: 1000, viewport: 800, inset: 24)
        let newAxis = MermaidLayout.viewerAxis(drawing: 500, viewport: 800, inset: 24)
        let offset = MermaidLayout.zoomedOffset(
            offset: 200, anchor: 400, natural: 1000,
            old: (1, oldAxis), new: (0.5, newAxis), viewport: 800
        )
        XCTAssertEqual(offset, 0)
    }

    // MARK: - Export

    func testExportIsTwiceAsLargeUntilTheCap() {
        XCTAssertEqual(MermaidLayout.exportPixelScale(natural: MermaidSize(width: 1946, height: 300)), 2)
        let huge = MermaidSize(width: 10_000, height: 400)
        XCTAssertEqual(MermaidLayout.exportPixelScale(natural: huge), 0.8192, accuracy: 1e-9)
    }
}
