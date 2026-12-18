import MokunGUIKit
import SwiftUI
import UIKit
import XCTest
@testable import MokunCompanion

/// Opt-in render of one question and answer in each body face, from the real transcript rows: Code sets body
/// text in the sans, Chat in Palatino, headings stay Palatino. Switch: `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`
/// (a folder on the Mac; the simulator writes there). Invented content.
@MainActor
final class CompanionProseFaceSnapshotTests: XCTestCase {
    private static let answer = """
    The bug is in `next_watering_slot()`: it computes the rest time in minutes but compares it with a \
    timestamp in seconds, so beds with a short interval never got a new slot.

    ## What I changed

    - `planner/schedule.py`: the rest time becomes one `timedelta`.
    - Frost days are skipped before a slot is handed out.
    - New test `test_short_interval_gets_slot`.

    ```python
    slot = bed.last_watered + timedelta(minutes=bed.rest_minutes)
    ```

    All 14 tests pass. Should frost days also apply to greenhouse beds?
    """

    private func message(_ id: String, role: String, text: String) throws -> ChatMessage {
        let json = try JSONSerialization.data(withJSONObject: ["id": id, "role": role, "text": text, "order": 0])
        return try JSONDecoder().decode(ChatMessage.self, from: json)
    }

    func testRenderBothFaces() throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let question = try message("u1", role: "user", text: "Why do short watering intervals never get a new slot?")
        let reply = try message("a1", role: "assistant", text: Self.answer)
        let store = FullMessageTextStore()
        for (name, face) in [("code", ProseFace.sans), ("chat", ProseFace.serif)] {
            let view = VStack(alignment: .leading, spacing: CompanionSpace.s16) {
                MessageRow(message: question, proseSize: 17, fullText: store)
                MessageRow(message: reply, proseSize: 17, fullText: store)
            }
            .padding(CompanionSpace.s20)
            .frame(width: 393, alignment: .topLeading)
            .fixedSize(horizontal: false, vertical: true)
            .background(CompanionTheme.windowBackground)
            .environment(\.proseFace, face)
            // UIKit layout, not `ImageRenderer`: a code block's scroll view and a list row's wrapping need it.
            let host = UIHostingController(rootView: view)
            let size = host.sizeThatFits(in: CGSize(width: 393, height: CGFloat.greatestFiniteMagnitude))
            let window = UIWindow(frame: CGRect(origin: .zero, size: size))
            window.rootViewController = host
            window.makeKeyAndVisible()
            host.view.frame = window.bounds
            host.view.layoutIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.5))
            let image = UIGraphicsImageRenderer(bounds: host.view.bounds).image { _ in
                host.view.drawHierarchy(in: host.view.bounds, afterScreenUpdates: true)
            }
            let png = try XCTUnwrap(image.pngData())
            try png.write(to: dir.appendingPathComponent("companion-prose-\(name).png"))
            window.isHidden = true
        }
    }
}
