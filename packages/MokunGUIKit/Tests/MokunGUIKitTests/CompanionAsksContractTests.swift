import XCTest
@testable import MokunGUIKit

/// `contracts/companion-asks.json`: what a question step shows and what an answer sends. The approval
/// card's half is read by `CompanionApprovalContractTests` in the iPhone app's tests.
final class CompanionAsksContractTests: EnglishUITestCase {
    private typealias Json = [String: Any]

    private func cases(_ key: String) throws -> [Json] {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/companion-asks.json")
        let table = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? Json)
        let all = try XCTUnwrap(table[key] as? [Json], key)
        XCTAssertFalse(all.isEmpty, key)
        return all
    }

    private func name(_ entry: Json) -> String { entry["name"] as? String ?? "" }

    private func choices(_ raw: Any?) -> [UserInputChoice] {
        (raw as? [Json] ?? []).map { UserInputChoice(id: $0["id"] as? String ?? "", label: $0["label"] as? String ?? "") }
    }

    private func submission(_ raw: Any?) -> UserInputSubmission? {
        guard let json = raw as? Json else { return nil }
        return UserInputSubmission(
            answer: json["answer"] as? String ?? "", optionId: json["optionId"] as? String,
            optionIds: json["optionIds"] as? [String], customText: json["customText"] as? String)
    }

    private func int(_ value: Any?) -> Int? { (value as? NSNumber)?.intValue }

    func testStepPresentation() throws {
        let hints = [
            "treeSelect": "Tree pickers are not available in this build — type the selected value.",
            "fileSelect": "File pickers are not available in this build — type a project-relative path.",
            "form": "Form layout is not available in this build — type answers as key=value lines."
        ]
        for entry in try cases("presentation") {
            let p = UserInputStepPresentation(
                kind: entry["kind"] as? String, hasOptions: entry["hasOptions"] as? Bool ?? false,
                allowFreeform: entry["allowFreeform"] as? Bool ?? false, multiSelect: entry["multiSelect"] as? Bool ?? false,
                stepIndex: int(entry["stepIndex"]), stepCount: int(entry["stepCount"]))
            let want = entry["expect"] as? Json ?? [:]
            XCTAssertEqual(p.kind.rawValue, want["kind"] as? String, name(entry))
            XCTAssertEqual(p.usesNativeKindUI, want["usesNativeKindUI"] as? Bool, name(entry))
            XCTAssertEqual(p.showsOptions, want["showsOptions"] as? Bool, name(entry))
            XCTAssertEqual(p.showsFreeformField, want["showsFreeformField"] as? Bool, name(entry))
            XCTAssertEqual(p.isMultiSelect, want["isMultiSelect"] as? Bool, name(entry))
            XCTAssertEqual(p.showsAnswerRow, want["showsAnswerRow"] as? Bool, name(entry))
            XCTAssertEqual(p.walksSteps, want["walksSteps"] as? Bool, name(entry))
            XCTAssertEqual(p.isFirstStep, want["isFirstStep"] as? Bool, name(entry))
            XCTAssertEqual(p.isLastStep, want["isLastStep"] as? Bool, name(entry))
            XCTAssertEqual(p.forwardMove.rawValue, want["forwardMove"] as? String, name(entry))
            let progress = want["progress"] as? Json
            XCTAssertEqual(
                p.progressLabel, progress.map { "\(int($0["current"]) ?? 0)/\(int($0["total"]) ?? 0)" }, name(entry))
            XCTAssertEqual(p.fallbackHint, (want["fallbackHint"] as? String).flatMap { hints[$0] }, name(entry))
        }
    }

    func testAnswerComposition() throws {
        for entry in try cases("single") {
            XCTAssertEqual(
                UserInputAnswerComposer.single(try XCTUnwrap(choices([entry["option"] as Any]).first)),
                submission(entry["expect"]), name(entry))
        }
        for entry in try cases("typed") {
            XCTAssertEqual(
                UserInputAnswerComposer.typed(entry["text"] as? String ?? ""), submission(entry["expect"]), name(entry))
        }
        for entry in try cases("multi") {
            XCTAssertEqual(
                UserInputAnswerComposer.multi(
                    options: choices(entry["options"]), selected: Set(entry["selected"] as? [String] ?? []),
                    text: entry["text"] as? String ?? ""),
                submission(entry["expect"]), name(entry))
        }
        for entry in try cases("stepAnswer") {
            XCTAssertEqual(
                UserInputAnswerComposer.stepAnswer(
                    options: choices(entry["options"]), selected: Set(entry["selected"] as? [String] ?? []),
                    text: entry["text"] as? String ?? "", multiSelect: entry["multiSelect"] as? Bool ?? false),
                submission(entry["expect"]), name(entry))
        }
    }

    func testToggleAndRestore() throws {
        for entry in try cases("toggle") {
            let next = UserInputAnswerComposer.toggled(Set(entry["selected"] as? [String] ?? []), entry["id"] as? String ?? "")
            XCTAssertEqual(next.sorted(), entry["expect"] as? [String], name(entry))
        }
        for entry in try cases("restored") {
            let answered = try XCTUnwrap(submission(entry["answered"])).self
            let restored = UserInputAnswered(
                answer: answered.answer, optionId: answered.optionId, optionIds: answered.optionIds,
                customText: answered.customText).restored
            let want = entry["expect"] as? Json ?? [:]
            XCTAssertEqual(restored.selected.sorted(), want["selected"] as? [String], name(entry))
            XCTAssertEqual(restored.text, want["text"] as? String, name(entry))
        }
    }
}
