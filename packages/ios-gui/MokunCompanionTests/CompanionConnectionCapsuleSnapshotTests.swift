import SwiftUI
import UIKit
import XCTest
@testable import MokunCompanion

/// Opt-in render of the connection capsule in each phase over a short transcript. Switch:
/// `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR` (a folder on the Mac; the simulator writes there). Invented content.
@MainActor
final class CompanionConnectionCapsuleSnapshotTests: XCTestCase {
    private func message(_ id: String, role: String, text: String) throws -> ChatMessage {
        let json = try JSONSerialization.data(withJSONObject: ["id": id, "role": role, "text": text, "order": 0])
        return try JSONDecoder().decode(ChatMessage.self, from: json)
    }

    func testRenderEveryPhase() throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let question = try message("u1", role: "user", text: "Can you add a rainy day to the trip plan?")
        let reply = try message(
            "a1", role: "assistant",
            text: "Sure. A rainy morning suits the museum, then the library exhibition and an early dinner in the old town.")
        let store = FullMessageTextStore()
        let synced = Date().addingTimeInterval(-25 * 60)
        let phases: [(String, ConnectionCapsule.Phase)] = [
            ("connecting", .connecting), ("offline", .offline), ("unreachable", .unreachable)
        ]
        for (name, phase) in phases {
            let view = VStack(alignment: .leading, spacing: CompanionSpace.s16) {
                MessageRow(message: question, proseSize: 17, fullText: store)
                MessageRow(message: reply, proseSize: 17, fullText: store)
            }
            .padding(.horizontal, CompanionSpace.s20)
            .padding(.top, 120)
            .frame(width: 393, height: 420, alignment: .topLeading)
            .overlay(alignment: .top) {
                ConnectionCapsule(phase: phase, lastSyncedAt: synced, retry: phase == .unreachable ? {} : nil)
            }
            .background(CompanionTheme.windowBackground)
            let host = UIHostingController(rootView: view)
            let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 393, height: 420))
            window.rootViewController = host
            window.makeKeyAndVisible()
            host.view.frame = window.bounds
            host.view.layoutIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.5))
            let image = UIGraphicsImageRenderer(bounds: host.view.bounds).image { _ in
                host.view.drawHierarchy(in: host.view.bounds, afterScreenUpdates: true)
            }
            try XCTUnwrap(image.pngData()).write(to: dir.appendingPathComponent("connection-\(name).png"))
            window.isHidden = true
        }
    }
}
