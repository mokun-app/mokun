import MokunGUIKit
import XCTest
@testable import Mokun

/// A quitting app writes what the last edit still owes its file, and never waits for ever.
@MainActor
final class PendingWritesTests: XCTestCase {
    private final class Writer: PendingWriter {
        var owesWrite = true
        var settled = 0
        var hangs = false

        func settleWrites() async {
            if hangs { try? await Task.sleep(for: .seconds(60)) }
            settled += 1
            owesWrite = false
        }
    }

    func testAMailDraftTypedJustBeforeTheQuitIsSaved() async {
        let seed = EmailDraftPresentation(
            to: ["harbor@example.com"], cc: [], bcc: [], subject: "Tide table", body: "Hello", mailtoUrl: "mailto:x")
        let model = EmailDraftModel(seed: seed, debounce: .seconds(60))
        var saved: [String] = []
        model.saver = { fields in
            saved.append(fields.subject)
            return EmailDraftSaveResult(success: true, mailtoUrl: "mailto:y")
        }
        PendingWrites.register(model)
        model.subject = "Tide table for March"
        XCTAssertTrue(PendingWrites.any)
        await PendingWrites.settleAll()
        XCTAssertEqual(saved, ["Tide table for March"])
        XCTAssertFalse(model.hasUnsavedEdits)
    }

    func testAWriterThatHangsKeepsNeitherTheOthersNorTheQuitWaiting() async {
        let stuck = Writer(), prompt = Writer()
        stuck.hangs = true
        PendingWrites.register(stuck)
        PendingWrites.register(prompt)
        await PendingWrites.settleAll(within: .milliseconds(50))
        XCTAssertEqual(prompt.settled, 1)
        XCTAssertEqual(stuck.settled, 0)
        stuck.owesWrite = false
    }

    func testAWriterThatOwesNothingIsLeftAlone() async {
        let idle = Writer()
        idle.owesWrite = false
        PendingWrites.register(idle)
        await PendingWrites.settleAll(within: .milliseconds(50))
        XCTAssertEqual(idle.settled, 0)
    }
}
