import XCTest
@testable import Mokun

final class OpenSourceLicensesTests: XCTestCase {
    func testReadsTheStagedRuntimeFolderBesideTheBundleResources() {
        let resources = URL(fileURLWithPath: "/Applications/Mokun.app/Contents/Resources")
        XCTAssertEqual(
            OpenSourceLicenses.fileURLs(resourceURL: resources).map { $0.path.replacingOccurrences(of: resources.path + "/", with: "") },
            ["Resources/runtime/LICENSE", "Resources/runtime/THIRD_PARTY_NOTICES"]
        )
    }

    func testMissingFilesGiveNoText() {
        XCTAssertNil(OpenSourceLicenses.loadText(resourceURL: URL(fileURLWithPath: "/nonexistent-mokun-resources")))
    }

    func testMatchesIgnoreCaseAndDiacriticsInOrder() {
        let text = "MIT License\nmit-like Résumé resume"
        let found = OpenSourceLicenses.matches(of: "mit", in: text)
        XCTAssertEqual(found.map(\.location), [0, 12])
        XCTAssertEqual(OpenSourceLicenses.matches(of: "RESUME", in: text).count, 2)
        XCTAssertTrue(OpenSourceLicenses.matches(of: "   ", in: text).isEmpty)
    }

    func testMatchesStopAtTheCap() {
        let text = String(repeating: "x ", count: OpenSourceLicenses.matchLimit + 10)
        XCTAssertEqual(OpenSourceLicenses.matches(of: "x", in: text).count, OpenSourceLicenses.matchLimit)
    }
}
