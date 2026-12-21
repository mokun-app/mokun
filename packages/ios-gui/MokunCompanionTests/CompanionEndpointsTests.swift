import Foundation
import XCTest
@testable import MokunCompanion

/// The origins one computer answers on, run over `endpoints` of `contracts/companion-link.json`, the table
/// the Android client's tests read too.
final class CompanionEndpointsTests: XCTestCase {
    private let fingerprint = String(repeating: "ab", count: 32)
    private let lan = "https://192.168.1.20:8790"
    private let tailnet = "https://100.100.1.10:8790"

    private struct Contract: Decodable {
        struct Origin: Decodable { let name: String; let raw: String; let expected: String? }
        struct Alternates: Decodable { let name: String; let raw: [String]; let primary: String; let expected: [String] }
        struct Learned: Decodable {
            let name: String
            let listed: [String]
            let known: [String]
            let primary: String
            let expected: [String]
        }
        struct Candidates: Decodable {
            let name: String
            let baseURL: String
            let alternates: [String]
            let lastWorking: String?
            let expected: [String]
        }
        struct Health: Decodable { let name: String; let body: String; let expected: [String]? }
        struct Probe: Decodable { let origin: String; let delayMs: Int; let answers: Bool }
        struct Race: Decodable { let name: String; let probes: [Probe]; let expected: String? }
        struct Endpoints: Decodable {
            let probeTimeout: Double
            let origin: [Origin]
            let alternates: [Alternates]
            let learned: [Learned]
            let candidates: [Candidates]
            let health: [Health]
            let race: [Race]
        }
        let endpoints: Endpoints
    }

    private func loadContract() throws -> Contract.Endpoints {
        // MokunCompanionTests → ios-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/companion-link.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url)).endpoints
    }

    func testTheProbeBudgetIsTheContractsOne() throws {
        XCTAssertEqual(CompanionEndpoints.probeTimeout, try loadContract().probeTimeout)
    }

    func testEveryOriginCase() throws {
        for item in try loadContract().origin {
            XCTAssertEqual(CompanionEndpoints.httpsOrigin(item.raw), item.expected, item.name)
        }
    }

    func testEveryAlternatesCase() throws {
        for item in try loadContract().alternates {
            XCTAssertEqual(CompanionEndpoints.alternates(item.raw, excluding: item.primary), item.expected, item.name)
        }
    }

    func testEveryLearnedCase() throws {
        for item in try loadContract().learned {
            XCTAssertEqual(
                CompanionEndpoints.learned(item.listed, keeping: item.known, excluding: item.primary), item.expected, item.name)
        }
    }

    func testEveryCandidatesCase() throws {
        for item in try loadContract().candidates {
            XCTAssertEqual(
                CompanionEndpoints.candidates(baseURL: item.baseURL, alternates: item.alternates, lastWorking: item.lastWorking),
                item.expected, item.name)
        }
    }

    func testEveryHealthCase() throws {
        for item in try loadContract().health {
            XCTAssertEqual(CompanionEndpoints.decode(health: Data(item.body.utf8)), item.expected, item.name)
        }
    }

    func testEveryRaceCase() async throws {
        for item in try loadContract().race {
            let probes = Dictionary(item.probes.map { ($0.origin, $0) }, uniquingKeysWith: { first, _ in first })
            let winner = await CompanionEndpoints.firstAnswering(item.probes.map(\.origin)) { origin in
                guard let probe = probes[origin] else { return false }
                try? await Task.sleep(for: .milliseconds(probe.delayMs))
                return probe.answers
            }
            XCTAssertEqual(winner, item.expected, item.name)
        }
    }

    func testHostDecodesWithoutAlternateURLs() throws {
        let id = UUID()
        let json = #"{"id":"\#(id.uuidString)","name":"My Mac","baseURL":"\#(lan)","fingerprint":"\#(fingerprint)"}"#
        let host = try JSONDecoder().decode(CompanionHost.self, from: Data(json.utf8))
        XCTAssertEqual(host.alternateURLs, [])
        let again = try JSONDecoder().decode(
            CompanionHost.self,
            from: JSONEncoder().encode(CompanionHost(name: "Mac", baseURL: lan, alternateURLs: [tailnet])))
        XCTAssertEqual(again.alternateURLs, [tailnet])
    }
}
