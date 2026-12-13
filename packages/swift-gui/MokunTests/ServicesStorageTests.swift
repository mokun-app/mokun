import Security
import XCTest
@testable import Mokun

final class ServicesStorageTests: XCTestCase {
    func testBoundedCacheKeepsTheMostRecentlyUsedEntries() {
        var cache = BoundedCache<String, Int>(limit: 2)
        cache["a"] = 1
        cache["b"] = 2
        XCTAssertEqual(cache["a"], 1)
        cache["c"] = 3
        XCTAssertNil(cache["b"], "b was the least recently used")
        XCTAssertEqual(cache["a"], 1)
        XCTAssertEqual(cache["c"], 3)
        XCTAssertEqual(cache.count, 2)
    }

    func testADeniedKeychainIsNotReadAsEmpty() {
        XCTAssertEqual(KeychainService.classifyBundleRead(status: errSecItemNotFound, json: nil), .missing)
        XCTAssertEqual(KeychainService.classifyBundleRead(status: errSecUserCanceled, json: nil), .unavailable)
        XCTAssertEqual(KeychainService.classifyBundleRead(status: errSecInteractionNotAllowed, json: nil), .unavailable)
        XCTAssertEqual(
            KeychainService.classifyBundleRead(status: errSecSuccess, json: #"{"openAiApiKey":"k"}"#),
            .loaded(["openAiApiKey": "k"])
        )
        XCTAssertEqual(
            KeychainService.classifyBundleRead(status: errSecSuccess, json: "not json"),
            .unavailable,
            "a bundle that cannot be parsed is never overwritten"
        )
    }

    func testExportBlanksEverySecretField() {
        let settings: [String: Any] = [
            "openAiApiKey": "sk-test-1",
            "customProviders": [["id": "local", "apiKey": "sk-test-2", "baseUrl": "http://localhost:1234"]],
            "providerApiKeys": ["acme": "sk-test-3"],
            "customProviderApiKey:local": "sk-test-4",
            "theme": "dark"
        ]
        let exported = KeychainService.sanitizedForExport(settings)
        XCTAssertEqual(exported["openAiApiKey"] as? String, "")
        XCTAssertEqual((exported["customProviders"] as? [[String: Any]])?.first?["apiKey"] as? String, "")
        XCTAssertEqual((exported["customProviders"] as? [[String: Any]])?.first?["baseUrl"] as? String, "http://localhost:1234")
        XCTAssertEqual((exported["providerApiKeys"] as? [String: Any])?["acme"] as? String, "")
        XCTAssertEqual(exported["customProviderApiKey:local"] as? String, "")
        XCTAssertEqual(exported["theme"] as? String, "dark")
    }

    func testBoundedCacheDropsAWholeSessionByPrefix() {
        var cache = BoundedCache<String, Int>(limit: 10)
        cache["s1|t1"] = 1
        cache["s1|t2"] = 2
        cache["s2|t1"] = 3
        cache.removeAll { $0.hasPrefix("s1|") }
        XCTAssertEqual(cache.count, 1)
        XCTAssertEqual(cache["s2|t1"], 3)
    }

    @MainActor
    func testProviderWritesCarryTheDefaultSlotNotTheFlatFields() throws {
        let sent = MokunAPIService.settingsWriteParams(
            [
                "customProviderBaseUrl": "https://llm.example.invalid/v1",
                "customProviderApiKey": "sk-test-flat",
                "customProviders": [["id": "default", "name": "Custom", "baseUrl": "", "apiKey": ""]],
                "theme": "dark",
            ],
            root: nil, replaceAllowedCommands: false, clearOverrides: []
        )
        let settings = try XCTUnwrap(sent["settings"] as? [String: Any])
        XCTAssertNil(settings["customProviderBaseUrl"])
        XCTAssertNil(settings["customProviderApiKey"])
        XCTAssertEqual(settings["theme"] as? String, "dark")
        let slots = try XCTUnwrap(settings["customProviders"] as? [[String: Any]])
        XCTAssertEqual(slots.count, 1)
        XCTAssertEqual(slots[0]["baseUrl"] as? String, "https://llm.example.invalid/v1")
        XCTAssertEqual(slots[0]["apiKey"] as? String, "sk-test-flat")
    }

    @MainActor
    func testProviderWritesKeepAFilledSlotAndCreateAMissingOne() throws {
        let filled = MokunAPIService.nestedProviderFields([
            "customProviderBaseUrl": "https://old.example.invalid/v1",
            "customProviders": [["id": "default", "name": "Custom", "baseUrl": "https://new.example.invalid/v1", "apiKey": ""]],
        ])
        let kept = try XCTUnwrap((filled["customProviders"] as? [[String: Any]])?.first)
        XCTAssertEqual(kept["baseUrl"] as? String, "https://new.example.invalid/v1")

        let created = MokunAPIService.nestedProviderFields([
            "customProviderBaseUrl": "https://llm.example.invalid/v1",
            "customProviders": [["id": "extra", "name": "Custom 2", "baseUrl": "https://x.example.invalid", "apiKey": ""]],
        ])
        let slots = try XCTUnwrap(created["customProviders"] as? [[String: Any]])
        XCTAssertEqual(slots.map { $0["id"] as? String }, ["default", "extra"])
        XCTAssertEqual(slots[0]["baseUrl"] as? String, "https://llm.example.invalid/v1")

        let none = MokunAPIService.nestedProviderFields(["customProviderBaseUrl": "", "customProviderApiKey": ""])
        XCTAssertNil(none["customProviders"])
        XCTAssertNil(none["customProviderBaseUrl"])
    }
}
