import Foundation
import XCTest
@testable import MokunCompanion

final class CompanionEndpointsTests: XCTestCase {
    private let fingerprint = String(repeating: "ab", count: 32)
    private let lan = "https://192.168.1.20:8790"
    private let tailnet = "https://100.100.1.10:8790"

    private func link(alts: [String]) -> String {
        var components = URLComponents()
        components.scheme = "mokun-companion"
        components.host = "pair"
        components.queryItems = [
            URLQueryItem(name: "url", value: lan), URLQueryItem(name: "code", value: "one-time-code"),
            URLQueryItem(name: "fp", value: fingerprint), URLQueryItem(name: "exp", value: "1700000300000")
        ] + alts.map { URLQueryItem(name: "alt", value: $0) }
        return components.url!.absoluteString
    }

    func testPairingLinkWithoutAltHasNoAlternates() throws {
        XCTAssertEqual(try XCTUnwrap(PairingPayload(scanned: link(alts: []))).alternateURLs, [])
    }

    func testPairingLinkCarriesRepeatedAlt() throws {
        let payload = try XCTUnwrap(PairingPayload(scanned: link(alts: [tailnet, "https://10.0.0.5:8790"])))
        XCTAssertEqual(payload.alternateURLs, [tailnet, "https://10.0.0.5:8790"])
    }

    func testPairingLinkDropsDuplicatesOfUrlAndInvalidAlt() throws {
        let payload = try XCTUnwrap(PairingPayload(
            scanned: link(alts: [lan, tailnet, tailnet + "/", "http://100.100.1.11:8790", "not a url", "https://100.100.1.12:8790/api"])))
        XCTAssertEqual(payload.alternateURLs, [tailnet])
    }

    func testCandidatesPutLastWorkingFirstAndDedupe() {
        XCTAssertEqual(
            CompanionEndpoints.candidates(baseURL: lan, alternates: [tailnet], lastWorking: nil), [lan, tailnet])
        XCTAssertEqual(
            CompanionEndpoints.candidates(baseURL: lan, alternates: [tailnet, lan], lastWorking: tailnet), [tailnet, lan])
        XCTAssertEqual(CompanionEndpoints.candidates(baseURL: lan, alternates: [], lastWorking: lan), [lan])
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

    func testLearningKeepsKnownNamesTheMacLeftOut() {
        let learned = CompanionEndpoints.learned(
            ["https://192.168.1.20:8790", "https://100.100.1.10:8790"],
            keeping: ["https://studio-mac.example-tailnet.ts.net:8790", "https://10.0.0.5:8790"],
            excluding: "https://192.168.1.20:8790")
        XCTAssertEqual(learned, ["https://100.100.1.10:8790", "https://studio-mac.example-tailnet.ts.net:8790"])
    }

    func testHealthEndpointsDecode() {
        let body = Data(#"{"ok":true,"host":"mac","endpoints":["\#(lan)","\#(tailnet)"]}"#.utf8)
        XCTAssertEqual(CompanionEndpoints.decode(health: body), [lan, tailnet])
        XCTAssertNil(CompanionEndpoints.decode(health: Data(#"{"ok":true}"#.utf8)))
        XCTAssertEqual(CompanionEndpoints.alternates([lan, tailnet], excluding: lan), [tailnet])
    }

    func testRaceTakesTheFirstOriginThatAnswers() async {
        let slow = lan
        let winner = await CompanionEndpoints.firstAnswering([lan, tailnet]) { origin in
            if origin == slow { try? await Task.sleep(for: .seconds(30)); return false }
            return true
        }
        XCTAssertEqual(winner, tailnet)
        let none = await CompanionEndpoints.firstAnswering([lan, tailnet]) { _ in false }
        XCTAssertNil(none)
    }
}
