import XCTest
@testable import MokunCompanion

/// A chat marked unavailable: the list is read again, typed text outlives the view, and a refused
/// attachment names the folder.
@MainActor
final class CompanionUnavailableRecheckTests: XCTestCase {
    func testTheListIsReadAfterFiveSecondsAndThenLessOftenDownToOnceAMinute() {
        XCTAssertEqual((1...7).map { UnavailableFolderRecheck.delay(attempt: $0) }, [5, 10, 20, 40, 60, 60, 60])
    }

    func testTypedTextIsThereForTheChatsNextViewAndNoOtherChats() {
        let holder = HeldComposerText()
        holder.hold("half a sentence", for: "a")
        XCTAssertEqual(holder.restore(for: "a"), "half a sentence")
        XCTAssertEqual(holder.restore(for: "b"), "")
        XCTAssertEqual(holder.restore(for: "a"), "", "another chat's view dropped it")
    }

    func testARefusedAttachmentNamesTheFolderNotTheConnection() {
        XCTAssertEqual(
            ChatView.needsSendNotice(folderUnavailable: true, host: "Mac"),
            SessionSummary.folderUnavailableText(host: "Mac"))
        XCTAssertNotEqual(
            ChatView.needsSendNotice(folderUnavailable: false, host: "Mac"),
            SessionSummary.folderUnavailableText(host: "Mac"))
    }
}
