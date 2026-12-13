import XCTest
@testable import MokunGUIKit

final class BrowserViewportMappingTests: XCTestCase {
    private let viewport = CGSize(width: 400, height: 800)

    func testImageRectFitsAndCentersTopAligned() {
        let rect = BrowserViewportMapping.imageRect(
            container: CGSize(width: 400, height: 400), imageSize: CGSize(width: 400, height: 800))
        XCTAssertEqual(rect, CGRect(x: 100, y: 0, width: 200, height: 400))
        XCTAssertEqual(BrowserViewportMapping.imageRect(container: .zero, imageSize: viewport), .zero)
    }

    func testTapMapsThroughTheFrameToViewportPixels() {
        let rect = CGRect(x: 100, y: 0, width: 200, height: 400)
        XCTAssertEqual(
            BrowserViewportMapping.viewportPoint(local: CGPoint(x: 200, y: 100), imageRect: rect, viewport: viewport),
            CGPoint(x: 200, y: 200))
        XCTAssertNil(BrowserViewportMapping.viewportPoint(local: CGPoint(x: 50, y: 100), imageRect: rect, viewport: viewport))
    }

    func testTheBottomRightEdgeStaysInsideTheViewport() {
        let rect = CGRect(x: 100, y: 0, width: 200, height: 400)
        let point = BrowserViewportMapping.viewportPoint(
            local: CGPoint(x: 299.9, y: 399.9), imageRect: rect, viewport: viewport)
        XCTAssertEqual(point, CGPoint(x: viewport.width - 1, y: viewport.height - 1))
    }

    func testPanScrollsOppositeToTheFingerInViewportPixels() {
        let rect = CGRect(x: 0, y: 0, width: 200, height: 400)
        let delta = BrowserViewportMapping.wheelDelta(
            travel: CGSize(width: 5, height: -30), imageRect: rect, viewport: viewport)
        XCTAssertEqual(delta, CGSize(width: -10, height: 60))
    }

    func testTouchClassification() {
        XCTAssertEqual(BrowserViewportMapping.classify(travel: 3, duration: 0.1), .tap)
        XCTAssertEqual(BrowserViewportMapping.classify(travel: 3, duration: 0.8), .longPress)
        XCTAssertEqual(BrowserViewportMapping.classify(travel: 40, duration: 0.8), .pan)
    }

    func testResizeTargetRejectsATransientSheetSize() {
        XCTAssertNil(BrowserViewportMapping.resizeTarget(for: CGSize(width: 20, height: 600)))
        let target = BrowserViewportMapping.resizeTarget(for: CGSize(width: 390.4, height: 610.6))
        XCTAssertEqual(target?.width, 390)
        XCTAssertEqual(target?.height, 611)
        XCTAssertEqual(BrowserViewportMapping.deviceScaleFactor(screenScale: 3), 2)
    }

    func testFramePacingBacksOffAndCaps() {
        XCTAssertNil(BrowserFramePacing.pause(afterRead: true, appActive: true))
        XCTAssertEqual(BrowserFramePacing.pause(afterRead: true, appActive: false), .milliseconds(500))
        XCTAssertEqual(BrowserFramePacing.pause(afterRead: false, appActive: true, failures: 1), .milliseconds(250))
        XCTAssertEqual(BrowserFramePacing.pause(afterRead: false, appActive: true, failures: 3), .seconds(1))
        XCTAssertEqual(BrowserFramePacing.pause(afterRead: false, appActive: true, failures: 40), .seconds(4))
    }
}

final class BrowserPageInputTests: XCTestCase {
    func testQueueMergesWheelsAndTextButKeepsClicksAndKeys() {
        var queue = BrowserPageInputQueue()
        queue.enqueue(.wheel(x: 1, y: 1, deltaX: 0, deltaY: 10))
        queue.enqueue(.wheel(x: 2, y: 3, deltaX: 1, deltaY: 5))
        queue.enqueue(.click(x: 4, y: 4, button: "left"))
        queue.enqueue(.text("a"))
        queue.enqueue(.text("b"))
        queue.enqueue(.key("Enter"))
        XCTAssertEqual(queue.pending, [
            .wheel(x: 2, y: 3, deltaX: 1, deltaY: 15),
            .click(x: 4, y: 4, button: "left"),
            .text("ab"),
            .key("Enter")
        ])
        XCTAssertEqual(queue.next(), .wheel(x: 2, y: 3, deltaX: 1, deltaY: 15))
    }

    func testKeyboardFieldEditsBecomeTextAndBackspaces() {
        XCTAssertEqual(BrowserPageInput.inputs(editing: "", to: "hi"), [.text("hi")])
        XCTAssertEqual(BrowserPageInput.inputs(editing: "hi", to: "hit"), [.text("t")])
        XCTAssertEqual(BrowserPageInput.inputs(editing: "hit", to: "hi"), [.key("Backspace")])
        XCTAssertEqual(BrowserPageInput.inputs(editing: "cat", to: "cow"),
                       [.key("Backspace"), .key("Backspace"), .text("ow")])
        XCTAssertEqual(BrowserPageInput.inputs(editing: "a", to: "a"), [])
    }

    func testPayloadsMatchTheRuntimeWire() {
        let click = BrowserPageInput.click(x: 3, y: 4, button: "right").payload
        XCTAssertEqual(click["kind"] as? String, "click")
        XCTAssertEqual(click["button"] as? String, "right")
        XCTAssertEqual(click["clickCount"] as? Int, 1)
        XCTAssertEqual(BrowserPageInput.key("Enter").payload["key"] as? String, "Enter")
    }
}
