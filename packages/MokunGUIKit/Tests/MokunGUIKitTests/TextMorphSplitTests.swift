import Foundation
import Testing
@testable import MokunGUIKit

/// `contracts/text-morph.json` is the cross-client table: Tauri's `splitTextMorph` asserts the same cases.
struct TextMorphSplitTests {
    private struct Case: Decodable {
        let name: String
        let old: String
        let new: String
        let keep: Bool
        let prefix: String
        let leaving: String
        let entering: String
        let suffix: String
    }

    private struct Contract: Decodable {
        let cases: [Case]
    }

    private func loadContract() throws -> Contract {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/text-morph.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    @Test func splitsEveryContractCase() throws {
        let contract = try loadContract()
        #expect(!contract.cases.isEmpty)
        for item in contract.cases {
            let split = TextMorphSplit.split(from: item.old, to: item.new, keep: item.keep)
            #expect(
                split == TextMorphSplit(
                    prefix: item.prefix, leaving: item.leaving, entering: item.entering, suffix: item.suffix
                ),
                "\(item.name)"
            )
            #expect(split.prefix + split.leaving + split.suffix == item.old, "\(item.name): old text")
            #expect(split.prefix + split.entering + split.suffix == item.new, "\(item.name): new text")
        }
    }

    @Test func unchangedTextMovesNothing() {
        #expect(TextMorphSplit.split(from: "Denkt nach", to: "Denkt nach").isUnchanged)
        #expect(!TextMorphSplit.split(from: "1 s", to: "2 s").isUnchanged)
    }
}
