import MokunGUIKit
import XCTest

/// Recipient splitting and the edit/save/adopt rules of the e-mail draft card
/// (`presentation.emailDraft`, IPC `updateEmailDraft`) shared by Mac and Companion.
@MainActor
final class EmailDraftModelTests: XCTestCase {
    private func presentation(
        to: [String] = ["legal@example.com"],
        subject: String = "Capacity estimate",
        body: String = "Hello team,\n\nplease review.",
        url: String = "mailto:legal@example.com?subject=Capacity%20estimate"
    ) -> EmailDraftPresentation {
        EmailDraftPresentation(to: to, cc: [], bcc: [], subject: subject, body: body, mailtoUrl: url)
    }

    /// Records every saved draft and answers with a URL derived from its subject.
    @MainActor
    private final class SaverSpy {
        var saved: [EmailDraftFields] = []
        var succeeds = true

        var saver: EmailDraftModel.Saver {
            { [self] fields in
                saved.append(fields)
                guard succeeds else { return EmailDraftSaveResult(success: false, reason: "offline") }
                return EmailDraftSaveResult(success: true, mailtoUrl: "mailto:?subject=\(fields.subject)")
            }
        }
    }

    // MARK: Pure helpers

    func testRecipientsSplitOnCommaAndSemicolonAndDropEmpties() {
        XCTAssertEqual(
            EmailDraftFields.recipients(from: " a@example.com, b@example.com;; Ada <c@example.com> ,"),
            ["a@example.com", "b@example.com", "Ada <c@example.com>"]
        )
        XCTAssertEqual(
            EmailDraftFields.recipients(from: #""Doe, Jane" <jane@example.com>; Max <max@example.org>"#),
            [#""Doe, Jane" <jane@example.com>"#, "Max <max@example.org>"]
        )
        XCTAssertEqual(EmailDraftFields.recipients(from: "  "), [])
        XCTAssertEqual(EmailDraftFields.recipientText(["a@example.com", "b@example.com"]), "a@example.com, b@example.com")
    }

    func testRecipientQuotesEscapeAndNeverSwallowTheRow() {
        XCTAssertEqual(
            EmailDraftFields.recipients(from: #""Doe \"J, Jr" <j@example.com>, b@example.com"#),
            [#""Doe \"J, Jr" <j@example.com>"#, "b@example.com"]
        )
        XCTAssertEqual(
            EmailDraftFields.recipients(from: #"Doe "Jane, <a@example.com>, b@example.com"#),
            [#"Doe "Jane"#, "<a@example.com>", "b@example.com"]
        )
    }

    func testRecipientTextQuotesADisplayNameWithASeparator() {
        let stored = ["Doe, Jane <j@example.com>", "b@example.com"]
        let text = EmailDraftFields.recipientText(stored)
        XCTAssertEqual(text, #""Doe, Jane" <j@example.com>, b@example.com"#)
        XCTAssertEqual(EmailDraftFields.recipients(from: text).count, 2)
        XCTAssertEqual(EmailDraftFields.recipientText([#""Doe, Jane" <j@example.com>"#]), #""Doe, Jane" <j@example.com>"#)
    }

    // MARK: Model

    func testEditsSaveOnceAfterTheDebounceWithNormalizedRecipients() async throws {
        let spy = SaverSpy()
        let model = EmailDraftModel(seed: presentation(), debounce: .milliseconds(20))
        model.saver = spy.saver
        model.toText = "legal@example.com; ops@example.com,"
        model.fieldsChanged()
        model.subject = "Capacity estimate v2"
        model.fieldsChanged()
        try await Task.sleep(for: .milliseconds(150))
        XCTAssertEqual(spy.saved.count, 1)
        XCTAssertEqual(spy.saved.first?.to, ["legal@example.com", "ops@example.com"])
        XCTAssertEqual(spy.saved.first?.subject, "Capacity estimate v2")
        XCTAssertEqual(model.mailtoUrl, "mailto:?subject=Capacity estimate v2")
        XCTAssertFalse(model.hasUnsavedEdits)
    }

    func testUpsertDoesNotClobberUnsavedEditsButReplacesACleanCopy() {
        let model = EmailDraftModel(seed: presentation())
        model.subject = "My subject"
        model.adopt(presentation(subject: "Runtime subject"))
        XCTAssertEqual(model.subject, "My subject")

        let clean = EmailDraftModel(seed: presentation())
        clean.adopt(presentation(subject: "Runtime subject", url: "mailto:?subject=Runtime"))
        XCTAssertEqual(clean.subject, "Runtime subject")
        XCTAssertEqual(clean.mailtoUrl, "mailto:?subject=Runtime")
    }

    func testFlushSavesPendingEditsBeforeOpeningAndReportsFailure() async {
        let spy = SaverSpy()
        let model = EmailDraftModel(seed: presentation(), debounce: .seconds(60))
        model.saver = spy.saver
        model.body = "New text"
        model.fieldsChanged()
        let saved = await model.flush()
        XCTAssertTrue(saved)
        XCTAssertEqual(spy.saved.last?.body, "New text")

        spy.succeeds = false
        model.body = "Newer text"
        let failed = await model.flush()
        XCTAssertFalse(failed)
        XCTAssertEqual(model.failure, "offline")
        XCTAssertTrue(model.hasUnsavedEdits)

        spy.succeeds = true
        model.body = "Newest text"
        let recovered = await model.flush()
        XCTAssertTrue(recovered)
        XCTAssertNil(model.failure)
        XCTAssertFalse(model.hasUnsavedEdits)
        XCTAssertEqual(spy.saved.last?.body, "Newest text")
    }

    func testLeavingTheScreenStillSavesPendingEdits() async throws {
        let spy = SaverSpy()
        let model = EmailDraftModel(seed: presentation(), debounce: .seconds(60))
        model.saver = spy.saver
        model.subject = "Edited just before scrolling away"
        model.fieldsChanged()
        model.cancelPendingWork()
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(spy.saved.last?.subject, "Edited just before scrolling away")
    }
}
