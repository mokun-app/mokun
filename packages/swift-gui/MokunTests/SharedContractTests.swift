import XCTest
@testable import Mokun

/// A file of the repository's `contracts/`, which the runtime and the other clients read too.
func sharedContract(_ name: String) throws -> [String: Any] {
    var root = URL(fileURLWithPath: #filePath)
    for _ in 0..<4 { root.deleteLastPathComponent() }
    let data = try Data(contentsOf: root.appendingPathComponent("contracts/\(name).json"))
    return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
}

@MainActor
final class SharedContractTests: XCTestCase {
    func testExportFormatsAreTheContractOnes() throws {
        let formats = try XCTUnwrap(sharedContract("artifact-export-formats")["formats"] as? [[String: String]])
        XCTAssertEqual(Set(DesignExportFormat.allCases.map(\.rawValue)), Set(formats.compactMap { $0["id"] }))
        XCTAssertEqual(
            Set(DesignExportFormat.allCases.filter(\.isRecording).map(\.rawValue)),
            Set(formats.filter { $0["kind"] == "video" }.compactMap { $0["id"] })
        )
        XCTAssertEqual(DesignExportFormat.wav.fileName(for: "artifacts/intro/index.html"), "index.wav")
    }

    func testCompareWordsAreTheContractOnes() throws {
        let contract = try sharedContract("design-compare-vocabulary")
        XCTAssertEqual(CompareDifference.Subject.allCases.map(\.rawValue), contract["subjects"] as? [String])
        XCTAssertEqual(CompareDifference.Property.allCases.map(\.rawValue), contract["properties"] as? [String])
    }

    func testKeychainSecretFieldsAreTheContractOnes() throws {
        let contract = try sharedContract("settings-secrets")
        XCTAssertEqual(KeychainService.apiKeyFields, contract["fields"] as? [String])
        let keyed = try XCTUnwrap(contract["keyedProviderKeys"] as? [[String: String]])
        for entry in keyed {
            let id = try XCTUnwrap(entry["providerId"]).trimmingCharacters(in: .whitespaces)
            XCTAssertEqual("\(KeychainService.keyedProviderKeyPrefix)\(id)", entry["key"])
        }
    }

    func testBrowserFrameWaitStaysWithinTheRouteBound() throws {
        let limits = try sharedContract("client-transport-limits")
        let bound = try XCTUnwrap(limits["browserPaneFrameWaitMaxMs"] as? Int)
        XCTAssertLessThanOrEqual(BrowserPaneStore.frameWaitMs, bound)
    }
}
