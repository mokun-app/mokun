import MokunGUIKit
import XCTest

/// Every field of the runtime's message presentation and rail step (`contracts/turn-presentation-wire.json`)
/// survives a decode and re-encode, or is listed here with why the native apps do not read it.
final class PresentationWireContractTests: XCTestCase {
    /// Dotted wire paths (`message.phrases.subtitle`); list items share their list's path.
    private static let notRead: [String: String] = [
        "message.fileChanges": "the Files Changed card reads the turn's finished summary",
        "step.fileChanges": "the Files Changed card reads the turn's finished summary",
        "message.targetPaths": "the runtime's turn groups count the files",
        "step.targetPaths": "the runtime's turn groups count the files",
        "message.outline": "outline rows are told apart by their `chapter` / `sideTask` card",
        "step.outline": "the runtime's turn groups already leave outline rows out",
        "step.todo": "the runtime's turn groups carry the plan item they split on",
        "message.phrases.subtitle": "text arrives localized; only the title key is branched on",
        "message.phrases.summary": "text arrives localized; only the title key is branched on",
        "message.phrases.outcome": "text arrives localized; only the title key is branched on",
        "message.phrases.activity": "text arrives localized; only the title key is branched on",
        "message.phrases.body": "text arrives localized; only the title key is branched on",
        "message.phrases.actions": "text arrives localized; only the title key is branched on",
        "message.phrases.title.args": "text arrives localized; only the title key is branched on",
        "step.phrases.subtitle": "text arrives localized; only the title key is branched on",
        "step.phrases.summary": "text arrives localized; only the title key is branched on",
        "step.phrases.outcome": "text arrives localized; only the title key is branched on",
        "step.phrases.activity": "text arrives localized; only the title key is branched on",
        "step.phrases.body": "text arrives localized; only the title key is branched on",
        "step.phrases.actions": "text arrives localized; only the title key is branched on",
        "step.phrases.title.args": "text arrives localized; only the title key is branched on",
        "step.browser.label": "the card's step labels arrive localized",
        "step.browser.engine": "`card.ownBrowser` says which browser the steps ran in",
        "step.browser.browserName": "`card.ownBrowser` says which browser the steps ran in",
        "step.browser.card.titlePhrase": "`title` arrives localized",
        "step.browser.card.steps.labelPhrase": "`label` arrives localized",
        "step.browser.card.ownBrowserPhrase": "`ownBrowser` arrives localized"
    ]

    func testTheWireFieldsAreReadOrListed() throws {
        let wire = try XCTUnwrap(
            JSONSerialization.jsonObject(with: ContractFile.data("turn-presentation-wire.json")) as? [String: Any])
        var missing: Set<String> = []
        try compare(MessagePresentation.self, wire["message"], "message", &missing)
        try compare(TurnStepSnapshot.self, wire["step"], "step", &missing)
        XCTAssertEqual(missing.sorted(), Self.notRead.keys.sorted())
    }

    private func compare<Value: Codable>(
        _ type: Value.Type, _ wire: Any?, _ path: String, _ missing: inout Set<String>
    ) throws {
        let wire = try XCTUnwrap(wire)
        let value = try JSONDecoder().decode(type, from: JSONSerialization.data(withJSONObject: wire))
        let kept = try JSONSerialization.jsonObject(with: JSONEncoder().encode(value))
        diff(wire, kept, path, &missing)
    }

    private func diff(_ wire: Any, _ kept: Any, _ path: String, _ missing: inout Set<String>) {
        if let wire = wire as? [String: Any] {
            guard let kept = kept as? [String: Any] else { return XCTFail("\(path) is no object") }
            for (key, value) in wire {
                if let other = kept[key] {
                    diff(value, other, "\(path).\(key)", &missing)
                } else {
                    missing.insert("\(path).\(key)")
                }
            }
        } else if let wire = wire as? [Any] {
            guard let kept = kept as? [Any], kept.count == wire.count else { return XCTFail("\(path) lost items") }
            for (value, other) in zip(wire, kept) { diff(value, other, path, &missing) }
        } else {
            XCTAssertEqual(wire as? NSObject, kept as? NSObject, path)
        }
    }
}
