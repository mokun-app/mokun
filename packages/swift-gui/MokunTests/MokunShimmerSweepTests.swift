import AppKit
import SwiftUI
import XCTest
@testable import Mokun

@MainActor
final class MokunShimmerSweepTests: XCTestCase {
    func testBandStartsBeforeTheLeadingEdgeAndEndsPastTheTrailingEdge() {
        let band = MokunShimmerSweep.bandWidth(width: 200, bandFraction: 0.5)
        XCTAssertEqual(band, 100)
        XCTAssertEqual(MokunShimmerSweep.bandOffset(progress: 0, width: 200, band: band, reversed: false), -100)
        XCTAssertEqual(MokunShimmerSweep.bandOffset(progress: 1, width: 200, band: band, reversed: false), 200)
        XCTAssertEqual(MokunShimmerSweep.bandOffset(progress: 0.5, width: 200, band: band, reversed: false), 50)
    }

    func testReversedSweepMirrorsTheTravel() {
        let band: CGFloat = 40
        for progress in [0, 0.25, 0.5, 1] as [CGFloat] {
            XCTAssertEqual(
                MokunShimmerSweep.bandOffset(progress: progress, width: 120, band: band, reversed: true),
                MokunShimmerSweep.bandOffset(progress: 1 - progress, width: 120, band: band, reversed: false),
                accuracy: 0.0001
            )
        }
    }

    func testUnmeasuredParentYieldsNoBand() {
        XCTAssertEqual(MokunShimmerSweep.bandWidth(width: 0, bandFraction: 0.55), 0)
        XCTAssertEqual(MokunShimmerSweep.bandWidth(width: -5, bandFraction: 0.55), 0)
    }

    func testStaggerDelayGrowsPerIndexAndNeverGoesNegative() {
        XCTAssertEqual(MokunSkeletonBar.staggerDelay(index: 0, step: 0.09), 0)
        XCTAssertEqual(MokunSkeletonBar.staggerDelay(index: 5, step: 0.09), 0.45, accuracy: 0.0001)
        XCTAssertEqual(MokunSkeletonBar.staggerDelay(index: -3, step: 0.09), 0)
    }

    func testShimmerRunsOnlyWhenAnimatedMotionAllowedAndSceneActive() {
        XCTAssertTrue(MokunSkeletonBar.isShimmering(animated: true, reduceMotion: false, sceneActive: true))
        XCTAssertFalse(MokunSkeletonBar.isShimmering(animated: false, reduceMotion: false, sceneActive: true))
        XCTAssertFalse(MokunSkeletonBar.isShimmering(animated: true, reduceMotion: true, sceneActive: true))
        XCTAssertFalse(MokunSkeletonBar.isShimmering(animated: true, reduceMotion: false, sceneActive: false))
    }

    func testRestingBarRendersAtItsFrame() {
        let host = NSHostingView(rootView: MokunSkeletonBar(width: 120, height: 14, animated: false))
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 300, height: 100),
            styleMask: [.titled],
            backing: .buffered,
            defer: false
        )
        window.contentView = host
        window.orderFrontRegardless()
        defer { window.orderOut(nil) }
        RunLoop.main.run(until: Date().addingTimeInterval(0.1))

        let size = host.fittingSize
        XCTAssertEqual(size.width, 120, accuracy: 1)
        XCTAssertEqual(size.height, 14, accuracy: 1)
        XCTAssertNotNil(host.bitmapImageRepForCachingDisplay(in: host.bounds))
    }
}
