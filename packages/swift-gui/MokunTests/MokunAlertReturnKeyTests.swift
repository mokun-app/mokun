import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Return runs a dialog's default button wherever the keyboard focus starts; it never deletes.
@MainActor
final class MokunAlertReturnKeyTests: XCTestCase {
    private func pressReturn(role: ButtonRole?, disabled: Bool = false) async throws -> [String] {
        var ran: [String] = []
        let card = MokunAlertCard(title: "Merge?", action: nil, dismiss: { ran.append("closed") }) {
            Button("Cancel", role: .cancel) { ran.append("cancel") }
            Button("Go", role: role) { ran.append("go") }.disabled(disabled)
        } message: { EmptyView() }
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 420, height: 200), styleMask: [.titled], backing: .buffered, defer: false
        )
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: card)
        window.makeKeyAndOrderFront(nil)
        defer { window.close() }
        try await Task.sleep(for: .milliseconds(300))
        for type in [NSEvent.EventType.keyDown, .keyUp] {
            let event = try XCTUnwrap(NSEvent.keyEvent(
                with: type, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: window.windowNumber, context: nil, characters: "\r", charactersIgnoringModifiers: "\r",
                isARepeat: false, keyCode: 36
            ))
            if type == .keyUp || !window.performKeyEquivalent(with: event) { window.sendEvent(event) }
        }
        try await Task.sleep(for: .milliseconds(200))
        return ran
    }

    func testReturnRunsTheDefaultButton() async throws {
        let ran = try await pressReturn(role: nil)
        XCTAssertEqual(ran, ["go", "closed"])
    }

    func testReturnNeverRunsADestructiveButton() async throws {
        let ran = try await pressReturn(role: .destructive)
        XCTAssertFalse(ran.contains("go"))
    }

    func testReturnWaitsForAnEnabledButton() async throws {
        let ran = try await pressReturn(role: nil, disabled: true)
        XCTAssertFalse(ran.contains("go"))
    }
}
