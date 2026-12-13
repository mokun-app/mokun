import XCTest
@testable import Mokun

final class SettingsPaneLogicTests: XCTestCase {
    private func settings() throws -> AppSettings {
        let json = Data("""
        {"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,
         "requestTimeoutMs":60000,"maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,
         "maxImageSizeMb":8,"provider":"lmstudio","defaultModel":"local","docSyncEnabled":false,"docSyncTech":"",
         "mcpEnabled":true,"cavemanLevel":"off","toonOutput":"off","toonDelimiter":",",
         "sessionAutoSave":true,"sessionPath":"","maxContextMessages":80,"skillsEnabled":true}
        """.utf8)
        return try JSONDecoder().decode(AppSettings.self, from: json)
    }

    func testExportRedactionBlanksEveryKeyKindAndKeepsIds() {
        let payload: [String: Any] = [
            "provider": "openai",
            "braveApiKey": "brave-secret",
            "customProviders": [
                ["id": "eden", "name": "Eden", "baseUrl": "https://llm.example.org/v1", "apiKey": "slot-secret"]
            ],
            "providerApiKeys": ["openai": "sk-secret", "mistral": "mk-secret"]
        ]
        let redacted = KeychainService.sanitizedForExport(payload)
        let slots = redacted["customProviders"] as? [[String: Any]]
        XCTAssertEqual(slots?.first?["apiKey"] as? String, "")
        XCTAssertEqual(slots?.first?["id"] as? String, "eden")
        XCTAssertEqual(slots?.first?["baseUrl"] as? String, "https://llm.example.org/v1")
        let keyed = redacted["providerApiKeys"] as? [String: Any]
        XCTAssertEqual(Set(keyed?.keys.map { $0 } ?? []), ["openai", "mistral"])
        XCTAssertTrue(keyed?.values.allSatisfy { ($0 as? String) == "" } ?? false)
        XCTAssertEqual(redacted["braveApiKey"] as? String, "")
        XCTAssertEqual(redacted["provider"] as? String, "openai")
        XCTAssertFalse(String(describing: redacted).contains("secret"))
    }

    func testMemoryTagsSplitOnCommasOnly() {
        XCTAssertEqual(MemoryTagParsing.parse("code review, #auth ,frontend"), ["code review", "auth", "frontend"])
        XCTAssertEqual(MemoryTagParsing.parse(" , ,"), [])
        XCTAssertEqual(MemoryTagParsing.parse("machine learning, swift ui"), ["machine learning", "swift ui"])
        XCTAssertEqual(MemoryTagParsing.parse("#a, ,#b,"), ["a", "b"])
        XCTAssertEqual(MemoryTagParsing.parse("#"), [])
    }

    func testSearchEngineChoiceMapsThreeFieldsToOneChoice() throws {
        var s = try settings()
        SearchEngineChoice.apply("exa", to: &s)
        XCTAssertEqual(SearchEngineChoice.current(s), "exa")
        SearchEngineChoice.apply("brave", to: &s)
        XCTAssertEqual(SearchEngineChoice.current(s), "brave")
        XCTAssertFalse(s.exaEnabled)
        SearchEngineChoice.apply("builtin", to: &s)
        XCTAssertEqual(SearchEngineChoice.current(s), "builtin")
        XCTAssertEqual(s.searchBackend, "brave")
    }
}
