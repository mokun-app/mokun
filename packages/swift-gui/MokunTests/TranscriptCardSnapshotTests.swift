import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Opt-in renders of the transcript's harness cards — a message another chat sent and an answer's
/// still-open note (`MOKUN_VISUAL_SNAPSHOT_DIR`, light + dark, offscreen). Every chat and item is invented.
@MainActor
final class TranscriptCardSnapshotTests: XCTestCase {
    private func directory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func render<Content: View>(_ name: String, width: CGFloat, @ViewBuilder _ content: () -> Content) async throws {
        let dir = try directory()
        let built = content()
        for scheme in [ColorScheme.light, .dark] {
            let page = built
                .padding(16)
                .frame(width: width, alignment: .topLeading)
                .fixedSize(horizontal: false, vertical: true)
                .background(MokunTheme.windowBackground)
                .environment(MokunAppState())
                .environment(MokunAPIService.shared)
                .environment(\.colorScheme, scheme)
            let host = NSHostingView(rootView: AnyView(page))
            host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
            host.frame = NSRect(origin: .zero, size: NSSize(width: width, height: max(host.fittingSize.height, 40)))
            let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window.appearance = host.appearance
            window.contentView = host
            try await Task.sleep(for: .milliseconds(500))
            host.layoutSubtreeIfNeeded()
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            try XCTUnwrap(rep.representation(using: .png, properties: [:]))
                .write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
            window.orderOut(nil)
        }
    }

    func testRenderSessionMessageCard() async throws {
        let sender = SessionMessageSender(
            sessionId: "0b7c2e1a-5d4f-4c39-9e21-6a8f3d2b1c40",
            title: "Leuchtturm-Szene: Nebel und Licht",
            body: "Hinweis aus der Parallel-Session: Ich habe `src/fog.js` und `src/lamp.css` geändert "
                + "(dichterer Nebel, wärmeres Licht). Bitte diese Dateien nicht mit altem Stand überschreiben."
        )
        try await render("session-message-card", width: 720) {
            SessionMessageCard(sender: sender, fallbackBody: "", timestamp: "08:42")
        }
    }

    func testRenderOpenWorkCard() async throws {
        let card = OpenWorkCardPresentation(
            heading: "Nach dieser Antwort noch offen",
            items: [
                OpenWorkCardItem(status: "unverified", statusLabel: "nicht geprüft", text: "Prüfe das Projekt"),
                OpenWorkCardItem(status: "in_progress", statusLabel: "in Arbeit", text: "Nebel-Shader für Safari anpassen"),
                OpenWorkCardItem(status: "pending", statusLabel: "offen", text: "Ladezeit der Texturen messen"),
            ],
            more: "…und 2 weitere"
        )
        try await render("open-work-card", width: 720) {
            OpenWorkCardView(card: card)
        }
    }
}
