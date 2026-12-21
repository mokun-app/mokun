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
        var reason: String? = "offline"
        var mailtoUrl: String?
        /// The answer carries the url the contract names; a test of its own gets one derived from the subject.
        var derivesUrl = true

        var saver: EmailDraftModel.Saver {
            { [self] fields in
                saved.append(fields)
                guard succeeds else { return EmailDraftSaveResult(success: false, reason: reason) }
                return EmailDraftSaveResult(success: true, mailtoUrl: derivesUrl ? "mailto:?subject=\(fields.subject)" : mailtoUrl)
            }
        }
    }

    // MARK: Contract: `contracts/composer-merge.json`

    private struct Contract: Decodable {
        struct Recipients: Decodable { let name: String; let text: String; let expected: [String] }
        struct RecipientText: Decodable { let name: String; let addresses: [String]; let expected: String }
        struct Fields: Decodable, Equatable {
            let to: [String]
            let cc: [String]
            let bcc: [String]
            let subject: String
            let body: String
        }
        struct Seed: Decodable {
            let to: [String]
            let cc: [String]
            let bcc: [String]
            let subject: String
            let body: String
            let mailtoUrl: String
        }
        struct Expect: Decodable {
            let subject: String?
            let body: String?
            let toText: String?
            let ccText: String?
            let bccText: String?
            let mailtoUrl: String?
            let hasUnsavedEdits: Bool?
            let saved: [Fields]?
            let failure: String?
            let failureIsNil: Bool?

            private enum Key: String, CodingKey {
                case subject, body, toText, ccText, bccText, mailtoUrl, hasUnsavedEdits, saved, failure
            }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: Key.self)
                subject = try c.decodeIfPresent(String.self, forKey: .subject)
                body = try c.decodeIfPresent(String.self, forKey: .body)
                toText = try c.decodeIfPresent(String.self, forKey: .toText)
                ccText = try c.decodeIfPresent(String.self, forKey: .ccText)
                bccText = try c.decodeIfPresent(String.self, forKey: .bccText)
                mailtoUrl = try c.decodeIfPresent(String.self, forKey: .mailtoUrl)
                hasUnsavedEdits = try c.decodeIfPresent(Bool.self, forKey: .hasUnsavedEdits)
                saved = try c.decodeIfPresent([Fields].self, forKey: .saved)
                failure = try c.decodeIfPresent(String.self, forKey: .failure)
                failureIsNil = c.contains(.failure) && failure == nil ? true : nil
            }
        }
        struct Step: Decodable {
            let op: String
            let toText: String?
            let ccText: String?
            let bccText: String?
            let subject: String?
            let body: String?
            let incoming: Seed?
            let succeeds: Bool?
            let reason: String?
            let mailtoUrl: String?
            let flushed: Bool?
            let expect: Expect?
        }
        struct Case: Decodable { let name: String; let seed: Seed; let steps: [Step] }
        struct Draft: Decodable { let debounceMillis: Int; let cases: [Case] }
        let recipients: [Recipients]
        let recipientText: [RecipientText]
        let emailDraft: Draft
    }

    private func loadContract() throws -> Contract {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/composer-merge.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    func testEveryRecipientRowOfTheContract() throws {
        for item in try loadContract().recipients {
            XCTAssertEqual(EmailDraftFields.recipients(from: item.text), item.expected, item.name)
        }
    }

    func testEveryRecipientTextOfTheContract() throws {
        for item in try loadContract().recipientText {
            XCTAssertEqual(EmailDraftFields.recipientText(item.addresses), item.expected, item.name)
        }
    }

    private func presentation(_ seed: Contract.Seed) -> EmailDraftPresentation {
        EmailDraftPresentation(
            to: seed.to, cc: seed.cc, bcc: seed.bcc, subject: seed.subject, body: seed.body, mailtoUrl: seed.mailtoUrl)
    }

    func testTheDebounceIsTheContractsOne() throws {
        XCTAssertEqual(EmailDraftModel.defaultDebounce, .milliseconds(try loadContract().emailDraft.debounceMillis))
    }

    func testEveryDraftScriptOfTheContract() async throws {
        for script in try loadContract().emailDraft.cases {
            let spy = SaverSpy()
            spy.derivesUrl = false
            let model = EmailDraftModel(seed: presentation(script.seed), debounce: .seconds(600))
            model.saver = spy.saver
            for (index, step) in script.steps.enumerated() {
                let label = "\(script.name), step \(index + 1)"
                switch step.op {
                case "edit":
                    if let text = step.toText { model.toText = text }
                    if let text = step.ccText { model.ccText = text }
                    if let text = step.bccText { model.bccText = text }
                    if let text = step.subject { model.subject = text }
                    if let text = step.body { model.body = text }
                    model.fieldsChanged()
                case "adopt":
                    model.adopt(presentation(try XCTUnwrap(step.incoming, label)))
                case "flush":
                    spy.succeeds = step.succeeds ?? true
                    spy.reason = step.reason
                    spy.mailtoUrl = step.mailtoUrl
                    let flushed = await model.flush()
                    XCTAssertEqual(flushed, step.flushed, label)
                default:
                    XCTFail("unknown op \(step.op)")
                }
                guard let expect = step.expect else { continue }
                if let v = expect.subject { XCTAssertEqual(model.subject, v, label) }
                if let v = expect.body { XCTAssertEqual(model.body, v, label) }
                if let v = expect.toText { XCTAssertEqual(model.toText, v, label) }
                if let v = expect.ccText { XCTAssertEqual(model.ccText, v, label) }
                if let v = expect.bccText { XCTAssertEqual(model.bccText, v, label) }
                if let v = expect.mailtoUrl { XCTAssertEqual(model.mailtoUrl, v, label) }
                if let v = expect.hasUnsavedEdits { XCTAssertEqual(model.hasUnsavedEdits, v, label) }
                if expect.failureIsNil == true { XCTAssertNil(model.failure, label) }
                if let v = expect.failure { XCTAssertEqual(model.failure, v, label) }
                if let v = expect.saved {
                    let got = spy.saved.map {
                        Contract.Fields(to: $0.to, cc: $0.cc, bcc: $0.bcc, subject: $0.subject, body: $0.body)
                    }
                    XCTAssertEqual(got, v, label)
                }
            }
            model.cancelPendingWork()
        }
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
