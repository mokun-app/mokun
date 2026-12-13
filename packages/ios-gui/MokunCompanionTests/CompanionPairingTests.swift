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

    func testParsesALinkWithPinAndExpiry() throws {
        let payload = try XCTUnwrap(PairingPayload(scanned: link()))
        XCTAssertEqual(payload.url, "https://192.168.1.20:8790")
        XCTAssertEqual(payload.code, "one-time-code")
        XCTAssertEqual(payload.fingerprint, fingerprint)
        XCTAssertTrue(payload.isExpired(now: Date(timeIntervalSince1970: 1_700_000_301)))
        XCTAssertFalse(payload.isExpired(now: Date(timeIntervalSince1970: 1_700_000_299)))
    }

    func testRefusesCleartextAddressesAndMissingOrMalformedPins() {
        XCTAssertNil(PairingPayload(scanned: link(url: "http://192.168.1.20:8790")))
        XCTAssertNil(PairingPayload(scanned: link(fp: "abcd")))
        XCTAssertNil(PairingPayload(scanned: link(code: "")))
        XCTAssertNil(PairingPayload(scanned: "mokun-companion://pair?url=https://mac.local:8790&token=old-shared-token"))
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
    private let fingerprint = String(repeating: "cd", count: 32)

    func testShareLinkCarriesItsText() throws {
        let url = try XCTUnwrap(URL(string: "mokun-companion://share?text=hello%20there"))
        XCTAssertEqual(CompanionDeepLink.route(url), .share(text: "hello there"))
    }

    func testEmptyShareIsIgnored() throws {
        XCTAssertNil(CompanionDeepLink.route(try XCTUnwrap(URL(string: "mokun-companion://share?text="))))
    }

    func testShareLinkCarriesAFileBatchWithOrWithoutText() throws {
        let id = "3F2504E0-4F89-11D3-9A0C-0305E82C3301"
        let filesOnly = try XCTUnwrap(URL(string: "mokun-companion://share?batch=\(id)"))
        XCTAssertEqual(CompanionDeepLink.route(filesOnly), .share(text: "", batch: id))
        let both = try XCTUnwrap(URL(string: "mokun-companion://share?text=Look&batch=\(id.lowercased())"))
        XCTAssertEqual(CompanionDeepLink.route(both), .share(text: "Look", batch: id))
    }

    /// Any app can open the link: a batch that is no UUID is dropped, and with no text nothing is left.
    func testACraftedBatchIsDropped() throws {
        let traversal = try XCTUnwrap(URL(string: "mokun-companion://share?batch=..%2F..%2FDocuments"))
        XCTAssertNil(CompanionDeepLink.route(traversal))
        let withText = try XCTUnwrap(URL(string: "mokun-companion://share?text=Hi&batch=..%2Fx"))
        XCTAssertEqual(CompanionDeepLink.route(withText), .share(text: "Hi", batch: nil))
    }

    func testPairLinkRoutesToTheAddMacFlow() throws {
        let raw = "mokun-companion://pair?url=https://10.0.0.5:8790&code=abc&fp=\(fingerprint)&exp=1700000300000"
        let url = try XCTUnwrap(URL(string: raw))
        XCTAssertEqual(CompanionDeepLink.route(url), .pair(link: url.absoluteString))
    }

    func testMalformedPairLinkAndForeignSchemesAreIgnored() throws {
        XCTAssertNil(CompanionDeepLink.route(try XCTUnwrap(URL(string: "mokun-companion://pair?url=http://x&code=a"))))
        XCTAssertNil(CompanionDeepLink.route(try XCTUnwrap(URL(string: "https://example.com/pair"))))
        XCTAssertNil(CompanionDeepLink.route(try XCTUnwrap(URL(string: "mokun-companion://other"))))
    }
}
