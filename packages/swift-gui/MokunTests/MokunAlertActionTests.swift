import SwiftUI
import XCTest
@testable import Mokun

final class MokunAlertActionTests: XCTestCase {
    func testActionRunsBeforeTheCardDismisses() {
        var log: [String] = []
        MokunAlertAction.perform({ log.append("action") }, then: { log.append("dismiss") })
        XCTAssertEqual(log, ["action", "dismiss"])
    }

    func testActionSeesStateThatDismissClears() {
        var candidate: String? = "note-7"
        var deleted: String?
        MokunAlertAction.perform({ deleted = candidate }, then: { candidate = nil })
        XCTAssertEqual(deleted, "note-7")
        XCTAssertNil(candidate)
    }

    func testPresentedBindingThatClearsItsStateCannotTurnTheActionIntoANoOp() {
        var pending: String? = "draft-3"
        var removed: [String] = []
        let isPresented = Binding<Bool>(get: { pending != nil }, set: { if !$0 { pending = nil } })
        MokunAlertAction.perform(
            { if let id = pending { removed.append(id) } },
            then: { isPresented.wrappedValue = false }
        )
        XCTAssertEqual(removed, ["draft-3"])
        XCTAssertFalse(isPresented.wrappedValue)
    }
}
