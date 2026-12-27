import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// A press on a drag source, followed through the window's mouse events: when it becomes a drag, that its release
/// always ends it, and what reaches the button below.
@MainActor
final class PointerDragTrackerTests: XCTestCase {
    private final class Log {
        var moves: [CGPoint] = []
        var drops = 0
        var cancels = 0
    }

    private let size = CGSize(width: 200, height: 100)
    private var window: NSWindow!
    private var log = Log()

    /// A source in the top half of the window, nothing in the bottom half.
    private func open(isEnabled: Bool = true) async throws {
        let log = Log()
        let root = VStack(spacing: 0) {
            Button {} label: { Color.gray.frame(width: size.width, height: size.height / 2).contentShape(Rectangle()) }
                .buttonStyle(.plain)
                .overlay(PointerDragSensor(
                    isEnabled: isEnabled,
                    onMove: { point, _ in log.moves.append(point) },
                    onDrop: { log.drops += 1 },
                    onCancel: { log.cancels += 1 }
                ))
            Color.clear.frame(width: size.width, height: size.height / 2)
        }
        self.log = log
        window = NSWindow(contentRect: CGRect(origin: .zero, size: size), styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: root)
        window.orderFrontRegardless()
        window.contentView?.layoutSubtreeIfNeeded()
        try await Task.sleep(for: .milliseconds(50))
    }

    override func tearDown() async throws {
        window?.close()
        window = nil
    }

    /// `point` counts from the top left, like SwiftUI's `.global`.
    private func send(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat) throws -> PointerDragTracker.Verdict {
        let event = try XCTUnwrap(NSEvent.mouseEvent(
            with: type, location: CGPoint(x: x, y: size.height - y), modifierFlags: [], timestamp: 0,
            windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1
        ))
        return PointerDragTracker.shared.handle(event)
    }

    func testAReleaseRightBehindTheMovesEndsTheDrag() async throws {
        try await open()
        for round in 1...3 {
            XCTAssertEqual(try send(.leftMouseDown, 20, 20), .pass)
            XCTAssertEqual(try send(.leftMouseDragged, 20, 60), .outside)
            XCTAssertEqual(try send(.leftMouseUp, 20, 70), .outside, "the button below takes no click")
            XCTAssertEqual(log.drops, round)
            XCTAssertEqual(log.moves.last, CGPoint(x: 20, y: 70), "the release counts as the last move")
        }
        XCTAssertEqual(log.cancels, 0)
    }

    /// The button's live state is up here, as it is while a real release still waits in the queue.
    func testADragWaitsForItsReleaseEventHoweverLateItIsHandled() async throws {
        try await open()
        _ = try send(.leftMouseDown, 20, 20)
        _ = try send(.leftMouseDragged, 20, 60)
        try await Task.sleep(for: .milliseconds(120))
        XCTAssertEqual(log.cancels, 0)
        _ = try send(.leftMouseUp, 20, 60)
        XCTAssertEqual(log.drops, 1)
    }

    func testAPointerThatMovesFreelyAgainMeansTheReleaseWasLost() async throws {
        try await open()
        _ = try send(.leftMouseDown, 20, 20)
        _ = try send(.leftMouseDragged, 20, 60)
        XCTAssertEqual(try send(.mouseMoved, 20, 65), .pass)
        XCTAssertEqual(log.cancels, 1)
        XCTAssertEqual(try send(.leftMouseUp, 20, 65), .pass)
        XCTAssertEqual(log.drops, 0)
    }

    func testAPressThatDoesNotTravelStaysAClick() async throws {
        try await open()
        XCTAssertEqual(try send(.leftMouseDown, 20, 20), .pass)
        XCTAssertEqual(try send(.leftMouseDragged, 22, 21), .pass)
        XCTAssertEqual(try send(.leftMouseUp, 22, 21), .pass)
        XCTAssertTrue(log.moves.isEmpty)
        XCTAssertEqual(log.drops, 0)
    }

    func testEscapePutsTheRowBackAndTheReleaseIsStillNoClick() async throws {
        try await open()
        _ = try send(.leftMouseDown, 20, 20)
        _ = try send(.leftMouseDragged, 20, 60)
        let escape = try XCTUnwrap(NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber,
            context: nil, characters: "\u{1b}", charactersIgnoringModifiers: "\u{1b}", isARepeat: false, keyCode: 53
        ))
        XCTAssertEqual(PointerDragTracker.shared.handle(escape), .swallow)
        XCTAssertEqual(log.cancels, 1)
        XCTAssertEqual(try send(.leftMouseUp, 20, 60), .outside)
        XCTAssertEqual(log.drops, 0)
        XCTAssertEqual(PointerDragTracker.shared.handle(escape), .pass, "nothing is held any more")
    }

    func testAPressBesideASourceOrOnADisabledOneIsNoDrag() async throws {
        try await open()
        _ = try send(.leftMouseDown, 20, 80)
        XCTAssertEqual(try send(.leftMouseDragged, 20, 20), .pass)
        XCTAssertEqual(try send(.leftMouseUp, 20, 20), .pass)
        window.close()
        try await open(isEnabled: false)
        _ = try send(.leftMouseDown, 20, 20)
        XCTAssertEqual(try send(.leftMouseDragged, 20, 60), .pass)
        XCTAssertEqual(try send(.leftMouseUp, 20, 60), .pass)
        XCTAssertEqual(log.drops, 0)
    }
}
