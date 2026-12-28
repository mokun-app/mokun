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

    /// The approval card in the composer dock, as tall as a small window allows it.
    func testRenderPermissionDiffCard() async throws {
        let dir = try directory()
        let short = "--- a/notes/garden.md\n+++ b/notes/garden.md\n@@ -1,3 +1,3 @@\n # Spring beds\n"
            + "-Plant tulips along the fence.\n+Plant crocuses along the fence, then tulips behind them so the bed flowers twice and the gap by the gate stays covered.\n Water on Fridays.\n"
        let second = "--- /dev/null\n+++ b/notes/seeds.txt\n@@ -0,0 +1,2 @@\n+basil\n+chives\n"
        let long = "--- a/notes/planting-log.csv\n+++ b/notes/planting-log.csv\n@@ -1,120 +1,120 @@\n"
            + (1...120).map { "-bed \($0): empty\n+bed \($0): lettuce\n" }.joined()
        let cases: [(String, String?, CGFloat, CGFloat)] = [
            ("short", short + second, 800, 760), ("long", long, 800, 760),
            ("long-small-window", long, 560, 460), ("none", nil, 800, 760),
        ]
        for (name, diff, windowHeight, width) in cases {
            var presentation: [String: Any] = [
                "title": "Approval needed", "subtitle": "", "preview": "Edit notes/garden.md", "alwaysLabel": "Always",
                "alwaysOptions": [["id": "mode", "kind": "mode", "label": "Always", "help": "Accept edits", "value": "accept-edits"]]
            ]
            presentation["diff"] = diff
            let json: [String: Any] = [
                "toolCallId": name, "toolName": "edit_file", "reason": "Edit notes/garden.md", "presentation": presentation
            ]
            let permission = try JSONDecoder().decode(
                PendingPermission.self, from: JSONSerialization.data(withJSONObject: json))
            for scheme in [ColorScheme.light, .dark] {
                let dock = ComposerDock(
                    permission: permission, userInput: nil, queue: [], queueModel: ComposerQueueViewModel(),
                    notices: [], showsPlan: false, dismissedPlan: nil, armsKeys: true,
                    onAllow: {}, onAllowAlways: { _ in }, onAllowAlwaysPath: { _ in }, onAllowAlwaysRule: { _ in },
                    onAllowAlwaysMode: { _ in }, onDeny: {}, onSubmitAnswer: { _, _ in }, onBackAnswer: {},
                    onCancelAnswer: {}, onDismissNotice: { _ in })
                    .frame(width: width, alignment: .topLeading)
                    .fixedSize(horizontal: false, vertical: true)
                    .background(MokunTheme.windowBackground)
                    .environment(\.composerWindowHeight, windowHeight)
                    .environment(MokunAppState())
                    .environment(MokunAPIService.shared)
                    .environment(\.colorScheme, scheme)
                let host = NSHostingView(rootView: AnyView(dock))
                host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
                host.frame = NSRect(x: 0, y: 0, width: width, height: windowHeight)
                let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
                window.appearance = host.appearance
                window.contentView = host
                try await Task.sleep(for: .milliseconds(700))
                // The dock and the box settle on measured heights, so size the picture after the first layout.
                let height = host.fittingSize.height
                host.frame.size.height = height
                window.setContentSize(host.frame.size)
                try await Task.sleep(for: .milliseconds(300))
                host.layoutSubtreeIfNeeded()
                if diff != nil {
                    let cap = ComposerLayoutBudget.dockMaxHeight(windowHeight: windowHeight)
                    XCTAssertLessThanOrEqual(height, cap + 70, "\(name): the answers stay inside the dock's share")
                }
                let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
                host.cacheDisplay(in: host.bounds, to: rep)
                try XCTUnwrap(rep.representation(using: .png, properties: [:])).write(
                    to: dir.appendingPathComponent("mac-\(name)-\(scheme == .dark ? "dark" : "light").png"))
                window.orderOut(nil)
            }
        }
    }
}
