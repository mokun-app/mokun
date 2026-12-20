import XCTest
@testable import Mokun

final class UsageRowsPresentationTests: XCTestCase {
    private let english = Locale(identifier: "en_US")

    private func budget(total: Int) -> TaskBudget {
        TaskBudget(promptTokens: total - 100, completionTokens: 100, turns: 2, warned: false, halted: false, warnAt: 0, haltAt: 0)
    }

    private func ledger(
        submitCost: Double? = nil,
        submitEstimated: Bool? = nil,
        session: UsageLedgerSessionTotals
    ) -> UsageLedgerView {
        UsageLedgerView(
            thisSubmit: UsageScopeTotals(costUsd: submitCost, costEstimated: submitEstimated),
            session: session
        )
    }

    func testRunAndChatAreOneCompactLineEach() throws {
        let presentation = UsageRowsPresentation(
            cacheHitRatio: 0.994,
            taskBudget: budget(total: 98_000),
            ledger: ledger(submitCost: 0.0421, session: UsageLedgerSessionTotals(
                promptTokens: 134_016, completionTokens: 1_659, costUsd: 1.5, incomplete: false, eventCount: 3
            )),
            locale: english
        )
        XCTAssertEqual(presentation.rows.map(\.label), ["From cache", "This run", "This chat"])
        XCTAssertEqual(presentation.rows[0].tokens?.text, "99%")
        XCTAssertNil(presentation.rows[0].cost)
        XCTAssertEqual(presentation.rows[1].tokens?.text, "98K tokens")
        XCTAssertEqual(presentation.rows[1].cost?.text, "$0.0421")
        XCTAssertEqual(presentation.rows[1].cost?.help, "Provider-reported")
        XCTAssertEqual(presentation.rows[2].tokens?.text, "136K tokens")
        XCTAssertEqual(presentation.rows[2].tokens?.help, "134,016 input · 1,659 output")
        XCTAssertEqual(presentation.rows[2].cost?.text, "$1.50")
    }

    func testEstimatedCostCarriesTheEstimateSentence() {
        let presentation = UsageRowsPresentation(
            cacheHitRatio: nil,
            taskBudget: nil,
            ledger: ledger(submitCost: 0.42, submitEstimated: true, session: UsageLedgerSessionTotals(
                costUsd: 2, costEstimated: true, incomplete: false, eventCount: 1
            )),
            locale: english
        )
        XCTAssertEqual(presentation.rows.map(\.label), ["This run", "This chat"])
        XCTAssertNil(presentation.rows[0].tokens)
        XCTAssertEqual(presentation.rows[0].cost?.text, "≈ $0.42")
        XCTAssertEqual(presentation.rows[0].cost?.help, UsageHonestyFormat.estimatedCostHelp)
        XCTAssertNil(presentation.rows[1].tokens)
        XCTAssertEqual(presentation.rows[1].cost?.text, "≈ $2.00")
        XCTAssertEqual(presentation.rows[1].cost?.help, UsageHonestyFormat.estimatedCostHelp)
    }

    func testIncompleteChatSaysIncompleteWithReasonAndNoCost() throws {
        let presentation = UsageRowsPresentation(
            cacheHitRatio: nil,
            taskBudget: nil,
            ledger: ledger(session: UsageLedgerSessionTotals(
                costUsd: 3, incomplete: true, incompleteReason: "Turn 2 has no usage", eventCount: 2
            )),
            locale: english
        )
        let chat = try XCTUnwrap(presentation.rows.first)
        XCTAssertEqual(chat.label, "This chat")
        XCTAssertEqual(chat.tokens, UsageRowsPresentation.Cell(text: "Incomplete", help: "Turn 2 has no usage", muted: true))
        XCTAssertNil(chat.cost)
    }

    func testNothingReportedMeansNoRows() {
        XCTAssertTrue(UsageRowsPresentation(cacheHitRatio: nil, taskBudget: nil, ledger: nil, locale: english).rows.isEmpty)
        let empty = ledger(session: UsageLedgerSessionTotals(incomplete: false, eventCount: 0))
        XCTAssertTrue(UsageRowsPresentation(cacheHitRatio: nil, taskBudget: nil, ledger: empty, locale: english).rows.isEmpty)
    }
}
