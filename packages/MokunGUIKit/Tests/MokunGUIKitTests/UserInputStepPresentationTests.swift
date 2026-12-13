import XCTest
@testable import MokunGUIKit

final class UserInputStepPresentationTests: EnglishUITestCase {
    func testMissingKindInfersChoiceFromOptions() {
        let p = UserInputStepPresentation(kind: nil, hasOptions: true, allowFreeform: false, stepIndex: nil, stepCount: nil)
        XCTAssertEqual(p.kind, .choice)
        XCTAssertTrue(p.showsOptions)
        XCTAssertFalse(p.showsFreeformField)
    }

    func testMissingKindWithoutOptionsIsText() {
        let p = UserInputStepPresentation(kind: nil, hasOptions: false, allowFreeform: false, stepIndex: nil, stepCount: nil)
        XCTAssertEqual(p.kind, .text)
        XCTAssertTrue(p.showsFreeformField)
    }

    func testUnknownKindFallsBackToInference() {
        let p = UserInputStepPresentation(kind: "slider", hasOptions: true, allowFreeform: false, stepIndex: nil, stepCount: nil)
        XCTAssertEqual(p.kind, .choice)
    }

    func testChoiceWithFreeformShowsBoth() {
        let p = UserInputStepPresentation(kind: "choice", hasOptions: true, allowFreeform: true, stepIndex: 0, stepCount: 1)
        XCTAssertTrue(p.showsOptions)
        XCTAssertTrue(p.showsFreeformField)
        XCTAssertNil(p.progressLabel)
    }

    func testNonNativeKindsFallBackToTypedAnswer() {
        for kind in ["treeSelect", "fileSelect", "form"] {
            let p = UserInputStepPresentation(kind: kind, hasOptions: true, allowFreeform: false, stepIndex: nil, stepCount: nil)
            XCTAssertFalse(p.usesNativeKindUI, kind)
            XCTAssertFalse(p.showsOptions, kind)
            XCTAssertTrue(p.showsFreeformField, kind)
            XCTAssertNotNil(p.fallbackHint, kind)
        }
    }

    func testProgressLabelForMultiStep() {
        let p = UserInputStepPresentation(kind: "text", hasOptions: false, allowFreeform: true, stepIndex: 1, stepCount: 3)
        XCTAssertEqual(p.progressLabel, "2/3")
        XCTAssertTrue(p.walksSteps)
        XCTAssertEqual(p.forwardMove, .next)
    }
}

final class UserInputAnswerComposerTests: XCTestCase {
    private let options = [
        UserInputChoice(id: "a", label: "Alpha"),
        UserInputChoice(id: "b", label: "Beta"),
        UserInputChoice(id: "c", label: "Gamma")
    ]

    func testSingleAnswersWithLabelAndId() {
        XCTAssertEqual(
            UserInputAnswerComposer.single(options[1]),
            UserInputSubmission(answer: "Beta", optionId: "b")
        )
    }

    func testMultiComposesLabelsInOptionOrderThenTypedText() {
        let result = UserInputAnswerComposer.multi(options: options, selected: ["c", "a"], text: "  mine ")
        XCTAssertEqual(result?.answer, "Alpha, Gamma; mine")
        XCTAssertEqual(result?.optionIds, ["a", "c"])
        XCTAssertEqual(result?.customText, "mine")
        XCTAssertNil(result?.optionId)
    }

    func testMultiWithoutTextCarriesNoCustomText() {
        let result = UserInputAnswerComposer.multi(options: options, selected: ["b"], text: "")
        XCTAssertEqual(result, UserInputSubmission(answer: "Beta", optionIds: ["b"]))
    }

    func testTypedTextAloneAndEmptySelection() {
        XCTAssertEqual(
            UserInputAnswerComposer.multi(options: options, selected: [], text: " own "),
            UserInputSubmission(answer: "own")
        )
        XCTAssertNil(UserInputAnswerComposer.multi(options: options, selected: [], text: "  "))
        XCTAssertNil(UserInputAnswerComposer.typed("\n"))
    }

    func testToggleFlipsMembership() {
        let on = UserInputAnswerComposer.toggled([], "a")
        XCTAssertEqual(on, ["a"])
        XCTAssertEqual(UserInputAnswerComposer.toggled(on, "a"), [])
    }

    func testMultiSelectNeedsAChoiceWithOptions() {
        let multi = UserInputStepPresentation(kind: "choice", hasOptions: true, allowFreeform: true, multiSelect: true, stepIndex: nil, stepCount: nil)
        XCTAssertTrue(multi.isMultiSelect)
        XCTAssertTrue(multi.showsAnswerRow)
        let noOptions = UserInputStepPresentation(kind: "choice", hasOptions: false, allowFreeform: false, multiSelect: true, stepIndex: nil, stepCount: nil)
        XCTAssertFalse(noOptions.isMultiSelect)
        let tree = UserInputStepPresentation(kind: "treeSelect", hasOptions: true, allowFreeform: false, multiSelect: true, stepIndex: nil, stepCount: nil)
        XCTAssertFalse(tree.isMultiSelect)
        let single = UserInputStepPresentation(kind: "choice", hasOptions: true, allowFreeform: false, stepIndex: nil, stepCount: nil)
        XCTAssertFalse(single.isMultiSelect)
        XCTAssertFalse(single.showsAnswerRow)
    }

    func testTheLastStepSendsAndASingleQuestionDoesNotWalk() {
        let last = UserInputStepPresentation(kind: nil, hasOptions: true, allowFreeform: false, stepIndex: 2, stepCount: 3)
        XCTAssertTrue(last.isLastStep)
        XCTAssertEqual(last.forwardMove, .submit)
        let single = UserInputStepPresentation(kind: nil, hasOptions: true, allowFreeform: false, stepIndex: 0, stepCount: 1)
        XCTAssertFalse(single.walksSteps)
        XCTAssertNil(single.progressLabel)
    }

    func testAnEarlierAnswerComesBackAsChosen() {
        XCTAssertEqual(UserInputAnswered(answer: "PDF", optionId: "pdf").restored.selected, ["pdf"])
        let ticked = UserInputAnswered(answer: "A, B; and C", optionIds: ["a", "b"], customText: "and C").restored
        XCTAssertEqual(ticked.selected, ["a", "b"])
        XCTAssertEqual(ticked.text, "and C")
        XCTAssertEqual(UserInputAnswered(answer: "Next week").restored.text, "Next week")
    }

    func testAWalkedPickOneStepSendsTheChosenOption() {
        let options = [UserInputChoice(id: "a", label: "A"), UserInputChoice(id: "b", label: "B")]
        XCTAssertEqual(
            UserInputAnswerComposer.stepAnswer(options: options, selected: ["b"], text: "", multiSelect: false),
            UserInputSubmission(answer: "B", optionId: "b"))
        XCTAssertNil(UserInputAnswerComposer.stepAnswer(options: options, selected: [], text: " ", multiSelect: false))
    }
}
