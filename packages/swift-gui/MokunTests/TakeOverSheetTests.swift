import XCTest
@testable import Mokun

/// What the take-over sheet says and sends for a runtime preview (`TakeOverSheetModel`, `TakeOverSheetStore`).
@MainActor
final class TakeOverSheetTests: XCTestCase {
    private let from = "From the design “Pitch”"

    private func preview(
        changes: [TakeOverChange] = [], theirs: Int = 0, ours: Int = 0, both: Int = 0,
        twoWay: Bool = false, upToDate: Bool = false
    ) -> TakeOverPreview {
        TakeOverPreview(
            changes: changes, theirs: theirs, ours: ours, both: both, twoWay: twoWay, upToDate: upToDate,
            modifiedAtMs: 40)
    }

    private func change(_ id: String, _ side: TakeOverChange.Side, _ action: TakeOverChange.Action = .changed,
                        tag: String, text: String? = nil) -> TakeOverChange {
        TakeOverChange(id: id, side: side, action: action, tag: tag, text: text)
    }

    private var conflicts: TakeOverPreview {
        preview(
            changes: [
                change("a", .theirs, tag: "p", text: "Tomatoes"),
                change("b", .both, tag: "h1", text: "Welcome"),
                change("c", .both, .removed, tag: "button"),
                change("d", .ours, .added, tag: "style", text: ".hero"),
            ], theirs: 1, ours: 1, both: 2)
    }

    func testWithoutConflictsItOffersTakeOverAndNotNow() {
        let model = TakeOverSheetModel(preview(theirs: 3), from: from, picks: [:])
        XCTAssertEqual(model.title, "Take over the newer version")
        XCTAssertEqual(model.summary, ["3 changes in the newer version"])
        XCTAssertEqual(model.buttons.map(\.label), ["Take over", "Not now"])
        XCTAssertTrue(model.buttons[0].isPrimary)
    }

    func testWithConflictsItAsksWhichVersionAndOffersTheThreeAnswers() {
        let model = TakeOverSheetModel(conflicts, from: from, picks: [:])
        XCTAssertEqual(model.title, "Which version do you want to keep?")
        XCTAssertEqual(model.buttons.map(\.id), [.theirs, .ours, .both, .notNow])
        XCTAssertEqual(model.buttons.map(\.label), [from, "Yours", "Keep both", "Not now"])
        XCTAssertEqual(model.summary.first, "2 elements are different in both versions.")
        XCTAssertEqual(model.note, "What you choose becomes a new version. You can undo it.")
    }

    func testRowsNameEachElementInPlainWords() {
        let rows = TakeOverSheetModel(conflicts, from: from, picks: [:]).rows
        XCTAssertEqual(rows.map(\.label), ["Text · Tomatoes", "Heading · Welcome", "Button", "Style · .hero"])
        XCTAssertEqual(rows.map(\.action), ["Changed", "Changed", "Removed", "Added"])
        XCTAssertEqual(rows.map(\.isConflict), [false, true, true, false])
    }

    func testAnOldCopyWithoutABaseSaysSo() {
        let model = TakeOverSheetModel(preview(both: 2, twoWay: true), from: from, picks: [:])
        XCTAssertTrue(model.summary.contains(
            "This copy has no record of the original, so every difference is yours to decide."))
    }

    func testFlippingAConflictTurnsTheFirstButtonIntoTheUsersChoices() {
        let picks: [String: TakeOverPick] = ["b": .ours]
        let model = TakeOverSheetModel(conflicts, from: from, picks: picks)
        XCTAssertEqual(model.buttons[0].label, "Take over my choices")
        XCTAssertEqual(model.rows.first { $0.id == "b" }?.pick, .ours)
        XCTAssertEqual(TakeOverSheetModel(conflicts, from: from, picks: ["b": .theirs]).buttons[0].label, from)
    }

    func testRequestsCarryTheMergeWithPicksOrTheWholeChoice() {
        let theirs = TakeOverSheetModel.request(for: .theirs, preview: conflicts, picks: ["c": .ours])
        XCTAssertEqual(theirs, TakeOverRequest(
            choice: "theirs", resolutions: ["b": "theirs", "c": "ours"], expectedModifiedAtMs: 40))
        XCTAssertEqual(
            TakeOverSheetModel.request(for: .both, preview: conflicts, picks: [:]),
            TakeOverRequest(choice: "both", resolutions: [:], expectedModifiedAtMs: 40))
        XCTAssertEqual(TakeOverSheetModel.request(for: .ours, preview: conflicts, picks: [:])?.choice, "ours")
        XCTAssertNil(TakeOverSheetModel.request(for: .notNow, preview: conflicts, picks: [:]))
    }

    // MARK: Store

    private final class Provider: TakeOverProviding {
        var preview: TakeOverPreview
        var answer: Result<TakeOverAnswer, Error>
        private(set) var requests: [TakeOverRequest] = []

        init(preview: TakeOverPreview, answer: Result<TakeOverAnswer, Error> = .success(TakeOverAnswer())) {
            self.preview = preview
            self.answer = answer
        }

        func previewTakeOver(ref: String, sessionId: String) async throws -> TakeOverPreview { preview }

        func takeOver(_ request: TakeOverRequest, ref: String, sessionId: String) async throws -> TakeOverAnswer {
            requests.append(request)
            return try answer.get()
        }
    }

    private func store(_ provider: Provider) -> TakeOverSheetStore {
        TakeOverSheetStore(sessionId: "s1", ref: "p.html", from: from, provider: provider)
    }

    func testTheStoreAnswersKeepBothAndHandsOverTheVariant() async {
        let provider = Provider(preview: conflicts, answer: .success(TakeOverAnswer(variantRef: "artifacts/v2.html")))
        let sheet = store(provider)
        await sheet.load()
        await sheet.answer(.both)
        XCTAssertTrue(sheet.isDone)
        XCTAssertEqual(sheet.variantRef, "artifacts/v2.html")
        XCTAssertEqual(provider.requests.map(\.choice), ["both"])
    }

    func testARefusalStaysInTheSheetInTheRuntimesWords() async {
        let refusal = DesignFailure(
            ["success": false, "code": "stale", "error": "This page changed since you opened it."], fallback: "x")
        let provider = Provider(preview: conflicts, answer: .failure(refusal))
        let sheet = store(provider)
        await sheet.load()
        sheet.pick("b", .ours)
        await sheet.answer(.theirs)
        XCTAssertFalse(sheet.isDone)
        XCTAssertEqual(sheet.error, "This page changed since you opened it.")
        XCTAssertEqual(sheet.picks, ["b": .ours])
    }

    func testNotNowClosesWithoutAskingTheRuntime() async {
        let provider = Provider(preview: conflicts)
        let sheet = store(provider)
        await sheet.load()
        await sheet.answer(.notNow)
        XCTAssertTrue(sheet.isDone)
        XCTAssertTrue(provider.requests.isEmpty)
    }
}
