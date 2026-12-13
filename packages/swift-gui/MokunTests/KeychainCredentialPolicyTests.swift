import XCTest
@testable import Mokun

/// `resolveBundle` is the whole credential policy in one pure function — it can
/// be tested without touching the real Keychain, which a test must never do.
final class KeychainCredentialPolicyTests: XCTestCase {

    // MARK: - The bug: keys could not be removed

    func testClearingAFieldInTheEditorRemovesTheStoredKey() {
        let next = KeychainService.resolveBundle(
            current: ["openAiApiKey": "sk-old", "geminiApiKey": "g-1"],
            from: ["openAiApiKey": "", "geminiApiKey": "g-1"],
            origin: .userEdit
        )
        XCTAssertNil(next["openAiApiKey"], "clearing the field must revoke the key")
        XCTAssertEqual(next["geminiApiKey"], "g-1", "untouched keys stay")
    }

    // MARK: - The trap: the runtime redacts keys, so its snapshots read empty

    func testEmptyFieldsInARuntimeSnapshotDoNotDeleteAnything() {
        // What getSettings() returns after a runtime restart: every key blanked
        // by settings-redaction.ts. Treating this as "cleared" would wipe them all.
        let stored = [
            "openAiApiKey": "sk-1",
            "anthropicApiKey": "ant-1",
            "braveApiKey": "brave-1"
        ]
        let blanked = Dictionary(
            uniqueKeysWithValues: KeychainService.apiKeyFields.map { ($0, "" as Any) }
        )
        let next = KeychainService.resolveBundle(
            current: stored,
            from: blanked,
            origin: .runtimeSnapshot
        )
        XCTAssertEqual(next, stored, "a redacted snapshot must never revoke keys")
    }

    func testRuntimeSnapshotStillHarvestsKeysItDoesKnow() {
        // While the runtime is warm it still holds the values in memory.
        let next = KeychainService.resolveBundle(
            current: [:],
            from: ["openAiApiKey": "sk-fresh"],
            origin: .runtimeSnapshot
        )
        XCTAssertEqual(next["openAiApiKey"], "sk-fresh")
    }

    // MARK: - Ordinary updates

    func testNewValueReplacesTheOldOne() {
        let next = KeychainService.resolveBundle(
            current: ["openAiApiKey": "sk-old"],
            from: ["openAiApiKey": "sk-new"],
            origin: .userEdit
        )
        XCTAssertEqual(next["openAiApiKey"], "sk-new")
    }

    func testAbsentFieldIsLeftAlone() {
        // A partial dict must not be read as "the user cleared everything else".
        let next = KeychainService.resolveBundle(
            current: ["openAiApiKey": "sk-1", "groqApiKey": "gq-1"],
            from: ["openAiApiKey": "sk-2"],
            origin: .userEdit
        )
        XCTAssertEqual(next["groqApiKey"], "gq-1")
    }

    func testNonStringValuesAreIgnored() {
        let next = KeychainService.resolveBundle(
            current: ["openAiApiKey": "sk-1"],
            from: ["openAiApiKey": 42],
            origin: .userEdit
        )
        XCTAssertEqual(next["openAiApiKey"], "sk-1")
    }

    func testClearingAKeyThatWasNeverStoredIsANoOp() {
        let next = KeychainService.resolveBundle(
            current: [:],
            from: ["openAiApiKey": ""],
            origin: .userEdit
        )
        XCTAssertTrue(next.isEmpty)
    }

    // MARK: - Field coverage

    func testEverySearchProviderKeyIsCoveredByThePolicy() {
        // exa/brave live in project settings rather than the global provider
        // slice; they still must round-trip through the Keychain.
        for field in ["exaApiKey", "braveApiKey"] {
            XCTAssertTrue(
                KeychainService.apiKeyFields.contains(field),
                "\(field) must be treated as a secret"
            )
            let next = KeychainService.resolveBundle(
                current: [field: "value"],
                from: [field: ""],
                origin: .userEdit
            )
            XCTAssertNil(next[field])
        }
    }

    func testCustomSlotApiKeyIsFlattenedIntoBundle() {
        let next = KeychainService.resolveBundle(
            current: [:],
            from: [
                "customProviders": [
                    ["id": "eden", "name": "Eden", "apiKey": "sk-slot"]
                ]
            ],
            origin: .userEdit
        )
        XCTAssertEqual(next["customProviderApiKey:eden"], "sk-slot")
    }

    func testClearingCustomSlotKeyRevokesIt() {
        let next = KeychainService.resolveBundle(
            current: ["customProviderApiKey:eden": "sk-old"],
            from: [
                "customProviders": [
                    ["id": "eden", "name": "Eden", "apiKey": ""]
                ]
            ],
            origin: .userEdit
        )
        XCTAssertNil(next["customProviderApiKey:eden"])
    }

    func testRuntimeSnapshotDoesNotClearCustomSlotKeys() {
        let next = KeychainService.resolveBundle(
            current: ["customProviderApiKey:eden": "sk-live"],
            from: [
                "customProviders": [
                    ["id": "eden", "name": "Eden", "apiKey": ""]
                ]
            ],
            origin: .runtimeSnapshot
        )
        XCTAssertEqual(next["customProviderApiKey:eden"], "sk-live")
    }

    // MARK: - Catalog providers (`providerApiKeys` map)

    func testCatalogProviderKeysAreStoredUnderTheirFlatCredentialKey() {
        let next = KeychainService.resolveBundle(
            current: ["providerApiKey:nebius": "nb-1"],
            from: ["providerApiKeys": ["zai": "zk-1", "nebius": ""]],
            origin: .userEdit
        )
        XCTAssertEqual(next["providerApiKey:zai"], "zk-1")
        XCTAssertNil(next["providerApiKey:nebius"], "clearing a catalog key revokes it")
    }

    func testRedactedCatalogKeysInARuntimeSnapshotKeepTheStoredOnes() {
        let stored = ["providerApiKey:cerebras": "csk-1"]
        let next = KeychainService.resolveBundle(
            current: stored,
            from: ["providerApiKeys": ["cerebras": ""]],
            origin: .runtimeSnapshot
        )
        XCTAssertEqual(next, stored)
    }

    // MARK: - Which fields are secret

    func testSecretFieldsListSlotAndCatalogKeysButNotOtherSettings() {
        let flat = KeychainService.flattenCustomSlotKeys([
            "theme": "dark",
            "customProviders": [["id": "eden", "apiKey": "sk-1"], ["id": "", "apiKey": "sk-ignored"], ["name": "no id", "apiKey": "sk-2"]],
            "providerApiKeys": ["zai": "zk-1", "": "zk-ignored"]
        ])
        let fields = KeychainService.secretFields(in: flat)
        XCTAssertTrue(fields.contains("customProviderApiKey:eden"))
        XCTAssertTrue(fields.contains("providerApiKey:zai"))
        XCTAssertFalse(fields.contains("theme"))
        XCTAssertFalse(fields.contains("customProviderApiKey:"))
        XCTAssertFalse(fields.contains("providerApiKey:"))
        XCTAssertTrue(KeychainService.apiKeyFields.allSatisfy(fields.contains))
        XCTAssertEqual(Set(fields).count, fields.count, "a field is listed once")
    }

    // MARK: - inject

    func testInjectFillsBlankFieldsFromTheBundleWithoutTheRealKeychain() {
        let bundle = [
            "openAiApiKey": "sk-1",
            "\(KeychainService.customSlotKeyPrefix)slot-a": "custom-key",
            "\(KeychainService.keyedProviderKeyPrefix)acme": "acme-key"
        ]
        let result = KeychainService.inject(
            into: [
                "openAiApiKey": "",
                "customProviders": [["id": "slot-a", "apiKey": ""], ["id": "slot-b", "apiKey": ""]]
            ],
            bundleSource: { bundle }
        )
        XCTAssertEqual(result["openAiApiKey"] as? String, "sk-1")
        let slots = result["customProviders"] as? [[String: Any]]
        XCTAssertEqual(slots?[0]["apiKey"] as? String, "custom-key")
        XCTAssertEqual(slots?[1]["apiKey"] as? String, "")
        XCTAssertEqual((result["providerApiKeys"] as? [String: Any])?["acme"] as? String, "acme-key")
        XCTAssertNil(result["\(KeychainService.keyedProviderKeyPrefix)acme"])
    }
}
