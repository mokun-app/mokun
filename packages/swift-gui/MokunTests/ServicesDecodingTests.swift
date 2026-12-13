import XCTest
@testable import Mokun

final class ServicesDecodingTests: XCTestCase {
    private struct Row: Decodable, Equatable {
        let id: String
        let n: Int
    }

    func testLossyArrayKeepsTheGoodRowsAndCountsTheBadOnes() throws {
        let json = #"[{"id":"a","n":1},{"id":"b"},{"id":"c","n":3},7]"#
        let list = try JSONDecoder().decode(LossyArray<Row>.self, from: Data(json.utf8))
        XCTAssertEqual(list.elements, [Row(id: "a", n: 1), Row(id: "c", n: 3)])
        XCTAssertEqual(list.skipped, 2)
    }

    func testDecodeLossyReadsAMissingOrWrongKeyAsEmpty() throws {
        struct Holder: Decodable {
            let rows: [Row]
            enum Keys: String, CodingKey { case rows }
            init(from decoder: Decoder) throws {
                rows = try decoder.container(keyedBy: Keys.self).decodeLossy(Row.self, forKey: .rows)
            }
        }
        XCTAssertEqual(try JSONDecoder().decode(Holder.self, from: Data("{}".utf8)).rows, [])
        XCTAssertEqual(try JSONDecoder().decode(Holder.self, from: Data(#"{"rows":"x"}"#.utf8)).rows, [])
        XCTAssertEqual(
            try JSONDecoder().decode(Holder.self, from: Data(#"{"rows":[{"id":"a","n":1},{}]}"#.utf8)).rows.count,
            1
        )
    }

    func testOneUndatedSessionDoesNotEmptyTheSidebar() async throws {
        let body = #"""
        {"id":"1","result":{"sessions":[
          {"id":"s1","title":"One","updatedAt":1700000000000},
          {"title":"No id at all"},
          {"id":"s3","title":"Three","updatedAt":1700000001000}]}}
        """#
        let sessions = try await MokunAPIService.shared.decodeSessionsResult(Data(body.utf8))
        XCTAssertEqual(sessions.map(\.id), ["s1", "s3"])
    }

    func testAStateWithOneDriftedMessageStillDecodes() throws {
        let data = try PreviewFixtures.data(named: "state")
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        var messages = object["messages"] as? [[String: Any]] ?? []
        messages.append(["id": "drift", "order": 99, "role": "narrator", "text": "x", "createdAt": 1])
        object["messages"] = messages
        object["providerHealth"] = "recovering"
        let state = try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: object))
        XCTAssertFalse(state.messages.contains { $0.id == "drift" })
        XCTAssertEqual(state.providerHealth, .degraded)
    }

    func testAPatchUpsertWithOneBadRowKeepsTheOthersAndReportsTheFailure() async {
        _ = PatchDecodeFailures.take()
        let patch: [String: Any] = ["messagesDelta": ["upsert": [
            ["id": "m1", "order": 1, "role": "user", "text": "hi", "createdAt": 1],
            ["id": "m2", "order": 2, "role": "narrator", "text": "?", "createdAt": 2]
        ]]]
        let prepared = AgentStatePatchPlane.predecoded(patch)
        let delta = prepared["messagesDelta"] as? [String: Any]
        XCTAssertEqual((delta?["upsert"] as? [StoreMessage])?.map(\.id), ["m1"])
        XCTAssertGreaterThan(PatchDecodeFailures.take(), 0)
    }

    func testUnknownPermissionValuesReadAsTheCautiousOne() throws {
        let access = try JSONDecoder().decode([AgentToolAccess].self, from: Data(#"["read","execute"]"#.utf8))
        XCTAssertEqual(access, [.read, .delete])
        XCTAssertEqual(AgentTrust(wire: nil), .trusted)
        XCTAssertEqual(AgentTrust(wire: "revoked"), .untrusted)
        XCTAssertEqual(AgentTrust(wire: "changed"), .changed)
    }
}
