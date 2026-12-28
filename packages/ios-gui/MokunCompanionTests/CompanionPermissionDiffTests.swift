import MokunGUIKit
import SwiftUI
import UIKit
import XCTest
@testable import MokunCompanion

/// The approval card of a file edit: `presentation.diff` takes the text preview's place. Invented content.
@MainActor
final class CompanionPermissionDiffTests: XCTestCase {
    private let twoFiles = "--- a/notes/garden.md\n+++ b/notes/garden.md\n@@ -1,3 +1,3 @@\n # Spring beds\n"
        + "-Plant tulips along the fence.\n+Plant crocuses along the fence, then tulips behind them.\n Water on Fridays.\n"
        + "--- /dev/null\n+++ b/notes/seeds.txt\n@@ -0,0 +1,2 @@\n+basil\n+chives\n"

    private func ask(diff: String?) throws -> PendingPermission {
        var presentation: [String: Any] = [
            "title": "Approval needed", "subtitle": "", "preview": "Edit notes/garden.md",
            "alwaysLabel": "Always", "alwaysOptions": [String]()
        ]
        presentation["diff"] = diff
        let json: [String: Any] = [
            "toolCallId": "e1", "toolName": "edit_file", "reason": "Edit notes/garden.md", "presentation": presentation
        ]
        return try JSONDecoder().decode(PendingPermission.self, from: JSONSerialization.data(withJSONObject: json))
    }

    func testTheDiffDecodesAndListsEveryFile() throws {
        let ask = try ask(diff: twoFiles)
        XCTAssertEqual(ask.presentation?.diff, twoFiles)
        guard case .diff(let files) = ApprovalCard.content(for: ask) else { return XCTFail("expected a diff") }
        XCTAssertEqual(files.map(\.path), ["notes/garden.md", "notes/seeds.txt"])
        XCTAssertEqual(files.map(\.additions), [1, 2])
    }

    func testWithoutADiffTheCardKeepsItsPreview() throws {
        let ask = try ask(diff: nil)
        XCTAssertNil(ask.presentation?.diff)
        XCTAssertEqual(ApprovalCard.content(for: ask), .preview)
    }

    /// Opt-in pictures (`TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`) of the card on a phone's width.
    func testRenderTheCard() throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let long = "--- a/notes/planting-log.csv\n+++ b/notes/planting-log.csv\n@@ -1,60 +1,60 @@\n"
            + (1...60).map { "-bed \($0): empty\n+bed \($0): lettuce\n" }.joined()
        for (name, diff) in [("short", twoFiles), ("long", long), ("none", nil)] {
            for style in [UIUserInterfaceStyle.light, .dark] {
                let parked = try ask(diff: diff)
                let view = ScrollView {
                    ApprovalCard(ask: parked, onDecide: { _ in fatalError("not tapped") })
                        .padding(CompanionSpace.s20)
                }
                .background(CompanionTheme.windowBackground)
                .preferredColorScheme(style == .dark ? .dark : .light)
                let host = UIHostingController(rootView: view)
                let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 375, height: 667))
                window.overrideUserInterfaceStyle = style
                host.overrideUserInterfaceStyle = style
                window.rootViewController = host
                window.makeKeyAndVisible()
                host.view.frame = window.bounds
                host.view.layoutIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.5))
                let image = UIGraphicsImageRenderer(bounds: host.view.bounds).image { _ in
                    host.view.drawHierarchy(in: host.view.bounds, afterScreenUpdates: true)
                }
                let scheme = style == .dark ? "dark" : "light"
                try XCTUnwrap(image.pngData()).write(to: dir.appendingPathComponent("ios-\(name)-\(scheme).png"))
                window.isHidden = true
            }
        }
    }
}
