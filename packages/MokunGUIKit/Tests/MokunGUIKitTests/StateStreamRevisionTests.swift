import XCTest
@testable import MokunGUIKit

/// The revision gate of the state stream, run over `contracts/state-stream.json`: the same table the
/// Android client's tests read.
final class StateStreamRevisionTests: XCTestCase {
    private struct Contract: Decodable {
        struct Stamp: Decodable, Equatable {
            var rev: Int?
            var baseRev: Int?
            var sessionId: String?
        }
        struct Step: Decodable {
            let op: String
            var rev: Int?
            var fullRev: Int?
            var stamp: Stamp?
            var session: String?
            var at: Double?
            var expect: String?
            var expectBool: Bool?

            private enum CodingKeys: String, CodingKey { case op, rev, fullRev, stamp, session, at, expect }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                op = try c.decode(String.self, forKey: .op)
                rev = try c.decodeIfPresent(Int.self, forKey: .rev)
                fullRev = try c.decodeIfPresent(Int.self, forKey: .fullRev)
                stamp = try c.decodeIfPresent(Stamp.self, forKey: .stamp)
                session = try c.decodeIfPresent(String.self, forKey: .session)
                at = try c.decodeIfPresent(Double.self, forKey: .at)
                if let flag = try? c.decodeIfPresent(Bool.self, forKey: .expect) {
                    expectBool = flag
                } else {
                    expect = try c.decodeIfPresent(String.self, forKey: .expect)
                }
            }
        }
        struct GateCase: Decodable {
            let name: String
            let steps: [Step]
        }
        struct StampCase: Decodable {
            let name: String
            let envelope: [String: AnyJSON]
            let expect: Stamp
        }
        let resyncRetryInterval: Double
        let header: String
        let resyncRequest: String
        let gate: [GateCase]
        let stamp: [StampCase]
    }

    /// A JSON value that keeps its kind, so an envelope reaches the stamp as a parsed wire object would.
    private struct AnyJSON: Decodable {
        let value: Any
        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if let v = try? c.decode(Bool.self) { value = v }
            else if let v = try? c.decode(Int.self) { value = v }
            else if let v = try? c.decode(Double.self) { value = v }
            else if let v = try? c.decode(String.self) { value = v }
            else { value = NSNull() }
        }
    }

    private func loadContract() throws -> Contract {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/state-stream.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    private func verdict(_ name: String?) throws -> StateStreamRevision.Verdict {
        switch name {
        case "apply": return .apply
        case "drop": return .drop
        case "dropAndResync": return .dropAndResync
        default: throw XCTSkip("unknown verdict \(name ?? "nil")")
        }
    }

    func testTheConstantsAreTheContractsOnes() throws {
        let contract = try loadContract()
        XCTAssertEqual(StateStreamRevision.resyncRetryInterval, contract.resyncRetryInterval)
        XCTAssertEqual(StateStreamRevision.header, contract.header)
        XCTAssertEqual(StateStreamRevision.resyncRequest, contract.resyncRequest)
    }

    func testEveryGateCaseOfTheContract() throws {
        let contract = try loadContract()
        XCTAssertFalse(contract.gate.isEmpty)
        for gateCase in contract.gate {
            var revision = StateStreamRevision()
            for (index, step) in gateCase.steps.enumerated() {
                let label = "\(gateCase.name), step \(index + 1)"
                switch step.op {
                case "adopt":
                    revision.adoptFull(rev: step.rev)
                case "reset":
                    revision.reset()
                case "predates":
                    XCTAssertEqual(revision.predates(fullRev: step.fullRev), step.expectBool, label)
                case "judge":
                    let stamp = StatePatchStamp(
                        rev: step.stamp?.rev, baseRev: step.stamp?.baseRev, sessionId: step.stamp?.sessionId)
                    let now = Date(timeIntervalSince1970: step.at ?? 0)
                    XCTAssertEqual(
                        revision.judge(stamp, currentSessionId: step.session, now: now), try verdict(step.expect), label)
                    XCTAssertEqual(revision.rev, step.rev, label)
                default:
                    XCTFail("unknown op \(step.op)")
                }
            }
        }
    }

    func testEveryStampCaseOfTheContract() throws {
        for stampCase in try loadContract().stamp {
            let envelope = stampCase.envelope.mapValues(\.value)
            let stamp = StatePatchStamp(envelope: envelope)
            XCTAssertEqual(stamp.rev, stampCase.expect.rev, stampCase.name)
            XCTAssertEqual(stamp.baseRev, stampCase.expect.baseRev, stampCase.name)
            XCTAssertEqual(stamp.sessionId, stampCase.expect.sessionId, stampCase.name)
        }
    }
}
