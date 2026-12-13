import UIKit
import XCTest
@testable import MokunCompanion

/// Pure composer, dictation, speech and photo logic of the chat view.
final class CompanionComposerLogicTests: XCTestCase {
    // MARK: - Photos

    private func jpeg(width: Int, height: Int) throws -> Data {
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let image = UIGraphicsImageRenderer(size: CGSize(width: width, height: height), format: format).image { context in
            UIColor.orange.setFill()
            context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        }
        return try XCTUnwrap(image.jpegData(compressionQuality: 0.9))
    }

    private func pixelSize(_ data: Data) throws -> (Int, Int) {
        let cg = try XCTUnwrap(UIImage(data: data)?.cgImage)
        return (cg.width, cg.height)
    }

    func testAnOversizedPhotoIsCappedInPixelsNotPoints() throws {
        let payload = try XCTUnwrap(ChatView.jpegPayload(from: try jpeg(width: 4000, height: 3000)))
        let (width, height) = try pixelSize(payload)
        XCTAssertEqual(width, 2048)
        XCTAssertEqual(height, 1536)
    }

    func testASmallPhotoKeepsItsSize() throws {
        let payload = try XCTUnwrap(ChatView.jpegPayload(from: try jpeg(width: 640, height: 480)))
        let (width, height) = try pixelSize(payload)
        XCTAssertEqual(width, 640)
        XCTAssertEqual(height, 480)
    }

    // MARK: - Text merges

    func testARejectedSendComesBackBeforeWhatWasTypedSince() {
        XCTAssertEqual(ComposerTextMerge.restored(rejected: "Plan the trip", current: ""), "Plan the trip")
        XCTAssertEqual(ComposerTextMerge.restored(rejected: "Plan the trip", current: "  "), "Plan the trip")
        XCTAssertEqual(ComposerTextMerge.restored(rejected: "Plan the trip", current: "Also hotels"), "Plan the trip\nAlso hotels")
        XCTAssertEqual(ComposerTextMerge.restored(rejected: "Plan the trip", current: "Plan the trip"), "Plan the trip")
    }

    func testEditingAsksOnlyWhenItWouldDropADraft() {
        XCTAssertTrue(ComposerTextMerge.editReplacesDraft("half a thought", editing: false))
        XCTAssertFalse(ComposerTextMerge.editReplacesDraft("  ", editing: false))
        XCTAssertFalse(ComposerTextMerge.editReplacesDraft("edit in progress", editing: true))
    }

    func testDictationAppendsToTheTypedBase() {
        var merge = DictationMerge(base: "Dear Ana,")
        XCTAssertEqual(merge.apply(transcript: "hello", currentText: "Dear Ana,"), "Dear Ana, hello")
        XCTAssertEqual(merge.apply(transcript: "hello there", currentText: "Dear Ana, hello"), "Dear Ana, hello there")
    }

    func testTextTypedWhileDictatingIsKept() {
        var merge = DictationMerge(base: "")
        XCTAssertEqual(merge.apply(transcript: "see you", currentText: ""), "see you")
        // The person types a word in the middle of the dictated text; the recognizer's next result still
        // carries everything it heard so far.
        XCTAssertEqual(merge.apply(transcript: "see you tomorrow", currentText: "see you soon"), "see you soon tomorrow")
        XCTAssertEqual(merge.apply(transcript: "see you tomorrow at nine", currentText: "see you soon tomorrow"), "see you soon tomorrow at nine")
    }

    // MARK: - Recognizer locale

    func testTheRecognizerFollowsThePreferredLanguage() {
        let supported = ["en_US", "de_DE", "fr_FR"]
        XCTAssertEqual(RecognizerLocale.pick(preferred: ["de-AT", "en-US"], supported: supported), "de-DE")
        XCTAssertEqual(RecognizerLocale.pick(preferred: ["fr-FR"], supported: supported), "fr-FR")
        XCTAssertNil(RecognizerLocale.pick(preferred: ["ja-JP"], supported: supported))
    }

    // MARK: - Asks

    func testAnAnswerFailedWhenTheSameQuestionStaysPending() throws {
        func ask(_ id: String, step: Int) throws -> PendingUserInput {
            let json: [String: Any] = ["id": id, "question": "Which one?", "stepIndex": step]
            return try JSONDecoder().decode(PendingUserInput.self, from: JSONSerialization.data(withJSONObject: json))
        }
        let before = try ask("q1", step: 0)
        XCTAssertTrue(UserInputOutcome.didNotGoThrough(before: before, after: try ask("q1", step: 0)))
        XCTAssertFalse(UserInputOutcome.didNotGoThrough(before: before, after: try ask("q1", step: 1)))
        XCTAssertFalse(UserInputOutcome.didNotGoThrough(before: before, after: nil))
    }
}
