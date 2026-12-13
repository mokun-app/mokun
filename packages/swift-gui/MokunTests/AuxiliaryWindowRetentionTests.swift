import AppKit
import XCTest
@testable import Mokun

/// Closed AppKit windows must not stay in a Swift array as zombies.
/// The mermaid preview button crashed in `objc_retain` because
/// `isReleasedWhenClosed` extra-released the window and the next click
/// messaged `isVisible` on that slot.
@MainActor
final class AuxiliaryWindowRetentionTests: XCTestCase {

    private var owner: AuxiliaryWindowRetention!

    override func setUp() async throws {
        try await super.setUp()
        owner = AuxiliaryWindowRetention()
    }

    override func tearDown() async throws {
        owner?.dropAll()
        owner = nil
        try await super.tearDown()
    }

    func testRetainTakesLifetimeSoCloseDoesNotExtraRelease() {
        let window = makeWindow()
        owner.retain(window)
        XCTAssertFalse(window.isReleasedWhenClosed)
        XCTAssertEqual(owner.retainedCount, 1)
        XCTAssertTrue(owner.retainedWindows.contains { $0 === window })
    }

    func testCloseDropsTheWindowBeforeTheNextRetain() {
        let first = makeWindow()
        owner.retain(first)
        first.close()
        XCTAssertEqual(owner.retainedCount, 0)

        let second = makeWindow()
        owner.retain(second)
        XCTAssertEqual(owner.retainedCount, 1)
        XCTAssertTrue(owner.retainedWindows.contains { $0 === second })
        // Messaging a live window after a prior close is the crash path:
        // the old `removeAll { !$0.isVisible }` hit the zombie here.
        XCTAssertFalse(second.isVisible)
        second.close()
        XCTAssertEqual(owner.retainedCount, 0)
    }

    func testMarkdownPreviewReopenAfterCloseDoesNotKeepAZombie() {
        defer { AuxiliaryWindowRetention.shared.dropAll() }
        MarkdownPreviewWindow.openHTML("<p>a</p>", title: "Mermaid")
        XCTAssertEqual(AuxiliaryWindowRetention.shared.retainedCount, 1)
        let first = AuxiliaryWindowRetention.shared.retainedWindows[0]
        XCTAssertEqual(first.title, "Mermaid")
        XCTAssertFalse(first.isReleasedWhenClosed)
        first.close()
        XCTAssertEqual(AuxiliaryWindowRetention.shared.retainedCount, 0)

        MarkdownPreviewWindow.openHTML("<p>b</p>", title: "Mermaid")
        XCTAssertEqual(AuxiliaryWindowRetention.shared.retainedCount, 1)
        AuxiliaryWindowRetention.shared.retainedWindows[0].close()
        XCTAssertEqual(AuxiliaryWindowRetention.shared.retainedCount, 0)
    }

    func testTwoWindowsStayUntilEachCloses() {
        let a = makeWindow()
        let b = makeWindow()
        owner.retain(a)
        owner.retain(b)
        XCTAssertEqual(owner.retainedCount, 2)
        a.close()
        XCTAssertEqual(owner.retainedCount, 1)
        XCTAssertTrue(owner.retainedWindows.contains { $0 === b })
        b.close()
        XCTAssertEqual(owner.retainedCount, 0)
    }

    func testRetainIsIdempotentForTheSameWindow() {
        let window = makeWindow()
        owner.retain(window)
        owner.retain(window)
        XCTAssertEqual(owner.retainedCount, 1)
        window.close()
    }

    private func makeWindow() -> NSWindow {
        NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 240, height: 120),
            styleMask: [.titled, .closable],
            backing: .buffered,
            defer: true
        )
    }
}
