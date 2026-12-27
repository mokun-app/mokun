import MokunGUIKit
import XCTest
@testable import Mokun

/// The live-rail cases of `contracts/state-stream.json`, the table the runtime and the other
/// clients read, run through the Mac's patch plane.
@MainActor
final class LiveTurnDeltaContractTests: XCTestCase {
    /// Wire fields the Mac's `LiveTurnPresentation` does not model: its header draws `collapseSummary`.
    private static let unmodelled = ["liveTurnPresentation.collapsePhrases"]

    private func table() throws -> [[String: Any]] {
        // MokunTests → swift-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/state-stream.json")
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        return try XCTUnwrap(root["merge"] as? [[String: Any]])
    }

    /// The value at a dotted path; a step through a list reads every element, a missing key reads null.
    private func project(_ value: Any, _ path: ArraySlice<Substring>) -> Any {
        guard let key = path.first else { return value }
        if let fields = value as? [String: Any] { return project(fields[String(key)] ?? NSNull(), path.dropFirst()) }
        if let items = value as? [Any] { return items.map { project($0, path) } }
        return NSNull()
    }

    private func held(_ state: AgentState) throws -> [String: Any] {
        guard let rail = state.liveTurnPresentation else { return [:] }
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(rail))
        return ["liveTurnPresentation": json]
    }

    func testEveryLiveTurnCaseOfTheContract() throws {
        let cases = try table().filter { row in
            (row["patches"] as? [[String: Any]])?.contains { $0["liveTurnDelta"] != nil } == true
        }
        XCTAssertFalse(cases.isEmpty)
        for row in cases {
            let name = row["name"] as? String ?? ""
            var state = AgentStatePatchContractTests.baseState()
            let initial = try XCTUnwrap(row["state"] as? [String: Any])
            if let rail = initial["liveTurnPresentation"] {
                AgentStatePatchPlane.apply(["liveTurnPresentation": rail], to: &state)
            }
            let patches = try XCTUnwrap(row["patches"] as? [[String: Any]])
            let after = try XCTUnwrap(row["after"] as? [[String: Any]])
            XCTAssertEqual(patches.count, after.count, name)
            for (index, patch) in patches.enumerated() {
                AgentStatePatchPlane.apply(patch, to: &state)
                let rail = try held(state)
                for (path, expected) in after[index] where !Self.unmodelled.contains(where: path.hasPrefix) {
                    let actual = project(rail, path.split(separator: ".")[...])
                    XCTAssertEqual(
                        actual as? NSObject, expected as? NSObject, "\(name), patch \(index + 1), \(path)")
                }
            }
        }
    }

    func testAnotherTurnWithoutAStartTimeDoesNotKeepTheLastOne() throws {
        var state = AgentStatePatchContractTests.baseState()
        state.liveTurnPresentation = LiveTurnPresentation(turnId: "t1", steps: [], startedAt: 10)
        AgentStatePatchPlane.apply(["liveTurnDelta": ["turnId": "t2", "upsertSteps": [Any]()] as [String: Any]], to: &state)
        XCTAssertGreaterThan(try XCTUnwrap(state.liveTurnPresentation).startedAt, 10)
    }
}
