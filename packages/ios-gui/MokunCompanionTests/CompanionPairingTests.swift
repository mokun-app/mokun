import Foundation
import XCTest
@testable import MokunCompanion

final class CompanionPairingTests: XCTestCase {
    private let fingerprint = String(repeating: "ab", count: 32)

    private func link(
        url: String = "https://192.168.1.20:8790", code: String = "one-time-code",
        fp: String? = nil, exp: String = "1700000300000"
    ) -> String {
        var components = URLComponents()
        components.scheme = "mokun-companion"
        components.host = "pair"
        components.queryItems = [
            URLQueryItem(name: "url", value: url), URLQueryItem(name: "code", value: code),
            URLQueryItem(name: "fp", value: fp ?? fingerprint), URLQueryItem(name: "exp", value: exp)
        ]
        return components.url!.absoluteString
    }

    struct Contract: Decodable {
        struct Expected: Decodable {
            let url: String
            let code: String
            let fingerprint: String
            let expiresAtMs: Double
            let alternateURLs: [String]
        }
        struct Facts: Decodable { let address: String; let fingerprint: String }
        struct Pairing: Decodable { let name: String; let link: String; let expected: Expected?; let facts: Facts? }
        struct Route: Decodable {
            let route: String
            let text: String?
            let batch: String?
            let link: String?
        }
        struct Deep: Decodable { let name: String; let url: String; let expected: Route? }
        let pairing: [Pairing]
        let deepLink: [Deep]
    }

    static func loadContract() throws -> Contract {
        // MokunCompanionTests → ios-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/companion-link.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    func testEveryPairingLinkOfTheContract() throws {
        for item in try Self.loadContract().pairing {
            let payload = PairingPayload(scanned: item.link)
            guard let expected = item.expected else {
                XCTAssertNil(payload, item.name)
                XCTAssertNil(PairingFacts(link: item.link), item.name)
                continue
            }
            let parsed = try XCTUnwrap(payload, item.name)
            XCTAssertEqual(parsed.url, expected.url, item.name)
            XCTAssertEqual(parsed.code, expected.code, item.name)
            XCTAssertEqual(parsed.fingerprint, expected.fingerprint, item.name)
            XCTAssertEqual(parsed.expiresAt.timeIntervalSince1970 * 1000, expected.expiresAtMs, accuracy: 0.5, item.name)
            XCTAssertEqual(parsed.alternateURLs, expected.alternateURLs, item.name)
            let facts = try XCTUnwrap(PairingFacts(link: item.link), item.name)
            XCTAssertEqual(facts.address, item.facts?.address, item.name)
            XCTAssertEqual(facts.fingerprint, item.facts?.fingerprint, item.name)
        }
    }

    func testALinkIsExpiredFromItsExpiryOn() throws {
        let payload = try XCTUnwrap(PairingPayload(scanned: link()))
        XCTAssertTrue(payload.isExpired(now: Date(timeIntervalSince1970: 1_700_000_301)))
        XCTAssertFalse(payload.isExpired(now: Date(timeIntervalSince1970: 1_700_000_299)))
    }

    func testPinAcceptsOnlyTheMatchingCertificate() {
        let der = Data("pretend certificate bytes".utf8)
        let pinned = CertificatePin.fingerprint(ofDER: der)
        XCTAssertEqual(pinned.count, 64)
        XCTAssertTrue(CertificatePin.matches(certificateDER: der, pinned: pinned))
        XCTAssertTrue(CertificatePin.matches(certificateDER: der, pinned: pinned.uppercased()))
        XCTAssertFalse(CertificatePin.matches(certificateDER: Data("another certificate".utf8), pinned: pinned))
        XCTAssertFalse(CertificatePin.matches(certificateDER: der, pinned: nil))
        XCTAssertFalse(CertificatePin.matches(certificateDER: der, pinned: ""))
    }

    func testAMacSavedBeforePinningMustPairAgain() {
        XCTAssertTrue(CompanionHost(name: "Old", baseURL: "http://100.64.0.2:8790").needsPairing)
        XCTAssertTrue(CompanionHost(name: "NoPin", baseURL: "https://mac.local:8790").needsPairing)
        XCTAssertFalse(CompanionHost(name: "New", baseURL: "https://mac.local:8790", fingerprint: fingerprint).needsPairing)
    }
}

final class CompanionDeepLinkTests: XCTestCase {
    func testEveryDeepLinkOfTheContract() throws {
        for item in try CompanionPairingTests.loadContract().deepLink {
            let url = try XCTUnwrap(URL(string: item.url), item.name)
            let route = CompanionDeepLink.route(url)
            guard let expected = item.expected else {
                XCTAssertNil(route, item.name)
                continue
            }
            switch expected.route {
            case "share": XCTAssertEqual(route, .share(text: expected.text ?? "", batch: expected.batch), item.name)
            case "pair": XCTAssertEqual(route, .pair(link: try XCTUnwrap(expected.link)), item.name)
            default: XCTFail("unknown route \(expected.route)")
            }
        }
    }
}
