import MokunGUIKit
import XCTest

/// The live-rail cases of `contracts/state-stream.json` through the Kit's rail and delta types.
final class LiveTurnDeltaTests: XCTestCase {
    /// Not modelled by `LiveTurnPresentation`: clients draw `collapseSummary`.
    private static let unmodelled = "liveTurnPresentation.collapsePhrases"

    private func decode<Value: Decodable>(_ type: Value.Type, _ object: Any) throws -> Value {
        try JSONDecoder().decode(type, from: JSONSerialization.data(withJSONObject: object))
    }

    /// The value at a dotted path; a step through a list reads every element, a missing key reads null.
    private func project(_ value: Any, _ path: ArraySlice<Substring>) -> Any {
        guard let key = path.first else { return value }
        if let fields = value as? [String: Any] { return project(fields[String(key)] ?? NSNull(), path.dropFirst()) }
        if let items = value as? [Any] { return items.map { project($0, path) } }
        return NSNull()
    }

    private func held(_ rail: LiveTurnPresentation?) throws -> [String: Any] {
        guard let rail else { return [:] }
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(rail))
        return ["liveTurnPresentation": json]
    }

    func testEveryLiveTurnCaseOfTheContract() throws {
        let root = try XCTUnwrap(
            JSONSerialization.jsonObject(with: ContractFile.data("state-stream.json")) as? [String: Any])
        let cases = try XCTUnwrap(root["merge"] as? [[String: Any]]).filter { row in
            (row["patches"] as? [[String: Any]])?.contains { $0["liveTurnDelta"] != nil } == true
        }
        XCTAssertFalse(cases.isEmpty)
        for row in cases {
            let name = row["name"] as? String ?? ""
            let initial = try XCTUnwrap(row["state"] as? [String: Any])
            var rail = try initial["liveTurnPresentation"].map { try decode(LiveTurnPresentation.self, $0) }
            let patches = try XCTUnwrap(row["patches"] as? [[String: Any]])
            let after = try XCTUnwrap(row["after"] as? [[String: Any]])
            for (index, patch) in patches.enumerated() {
                if let full = patch["liveTurnPresentation"] {
                    rail = full is NSNull ? nil : try decode(LiveTurnPresentation.self, full)
                }
                if let object = patch["liveTurnDelta"] {
                    let delta = try decode(LiveTurnDelta.self, object)
                    XCTAssertTrue(delta.undecodableKeys.isEmpty, name)
                    rail = delta.applied(to: rail)
                }
                let state = try held(rail)
                for (path, expected) in after[index]
                where path.hasPrefix("liveTurnPresentation") && !path.hasPrefix(Self.unmodelled) {
                    XCTAssertEqual(
                        project(state, path.split(separator: ".")[...]) as? NSObject, expected as? NSObject,
                        "\(name), patch \(index + 1), \(path)")
                }
            }
        }
    }

    func testTheDesignStepIsSetKeptAndCleared() throws {
        let set = try delta(#"{"turnId":"t1","designStage":{"stage":"write","change":true}}"#)
        let held = set.applied(to: nil, now: 1)
        XCTAssertEqual(held.designStage, DesignStagePresentation(stage: .write, change: true))
        XCTAssertEqual(try delta(#"{"turnId":"t1"}"#).applied(to: held).designStage, held.designStage)
        XCTAssertNil(try delta(#"{"turnId":"t1","designStage":null}"#).applied(to: held).designStage)
        XCTAssertNil(try delta(#"{"turnId":"t2"}"#).applied(to: held).designStage)
        let again = try JSONDecoder().decode(LiveTurnDelta.self, from: JSONEncoder().encode(set))
        XCTAssertEqual(again.designStage, set.designStage)
    }

    func testAnUnknownDesignStepIsNoStepAndFailsNothing() throws {
        let unknown = try delta(#"{"turnId":"t1","startedAt":5,"designStage":{"stage":"polish","change":false}}"#)
        XCTAssertEqual(unknown.designStage, .cleared)
        XCTAssertTrue(unknown.undecodableKeys.isEmpty)
        let rail = try JSONDecoder().decode(
            LiveTurnPresentation.self,
            from: Data(#"{"turnId":"t1","steps":[],"startedAt":1,"designStage":{"stage":"polish","change":false}}"#.utf8))
        XCTAssertNil(rail.designStage)
    }

    private func delta(_ json: String) throws -> LiveTurnDelta {
        try JSONDecoder().decode(LiveTurnDelta.self, from: Data(json.utf8))
    }

    func testAbsentNullAndAValueStayApartForEveryField() throws {
        let absent = try delta(#"{"turnId":"t1"}"#)
        XCTAssertEqual(absent.collapseSummary, .unchanged)
        XCTAssertEqual(absent.groups, .unchanged)
        XCTAssertEqual(absent.filesChanged, .unchanged)
        XCTAssertEqual(absent.deliverableFiles, .unchanged)
        XCTAssertEqual(absent.bodiesDeferred, .unchanged)
        let cleared = try delta("""
        {"turnId":"t1","collapseSummary":null,"groups":null,"filesChanged":null,"deliverableFiles":null,
         "bodiesDeferred":null}
        """)
        XCTAssertEqual(cleared.collapseSummary, .cleared)
        XCTAssertEqual(cleared.groups, .cleared)
        XCTAssertEqual(cleared.filesChanged, .cleared)
        XCTAssertEqual(cleared.deliverableFiles, .cleared)
        XCTAssertEqual(cleared.bodiesDeferred, .cleared)
        for sent in [absent, cleared, try delta(#"{"turnId":"t1","startedAt":4,"bodiesDeferred":true}"#)] {
            let again = try JSONDecoder().decode(LiveTurnDelta.self, from: JSONEncoder().encode(sent))
            XCTAssertEqual(again, sent)
        }
    }

    func testAPartThatDoesNotDecodeIsNamedAndTheRestApplies() throws {
        let broken = try delta(#"{"turnId":"t1","upsertSteps":[{"id":"x"}],"groups":5,"collapseSummary":"new"}"#)
        XCTAssertEqual(broken.undecodableKeys, ["upsertSteps", "groups"])
        let held = LiveTurnPresentation(turnId: "t1", steps: [], startedAt: 10, groups: [])
        let next = broken.applied(to: held)
        XCTAssertEqual(next.groups, [])
        XCTAssertEqual(next.collapseSummary, "new")
        XCTAssertThrowsError(try delta(#"{"turnId":""}"#))
        XCTAssertThrowsError(try delta(#"{"upsertSteps":[]}"#))
    }

    func testAnotherTurnWithoutAStartTimeTakesTheClock() throws {
        let held = LiveTurnPresentation(turnId: "t1", steps: [], startedAt: 10, collapseSummary: "one")
        let next = try delta(#"{"turnId":"t2"}"#).applied(to: held, now: 99)
        XCTAssertEqual(next.startedAt, 99)
        XCTAssertNil(next.collapseSummary)
    }

    func testAReshapedCreatedFileListNeverFailsTheRail() throws {
        let rail = try JSONDecoder().decode(
            LiveTurnPresentation.self,
            from: Data(#"{"turnId":"t1","steps":[],"startedAt":1,"deliverableFiles":[{"path":1}]}"#.utf8))
        XCTAssertNil(rail.deliverableFiles)
    }
}
