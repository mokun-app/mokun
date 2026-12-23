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

    // MARK: - Text merges and recognizer locale: `contracts/composer-merge.json`

    private struct Contract: Decodable {
        struct Restored: Decodable { let name: String; let rejected: String; let current: String; let expected: String }
        struct Edit: Decodable { let name: String; let text: String; let editing: Bool; let expected: Bool }
        struct Step: Decodable { let transcript: String; let current: String; let expected: String }
        struct Dictation: Decodable { let name: String; let base: String; let steps: [Step] }
        struct Locale: Decodable {
            let name: String
            let preferred: [String]
            let supported: [String]
            let expected: String?
        }
        let restored: [Restored]
        let editReplacesDraft: [Edit]
        let dictation: [Dictation]
        let recognizerLocale: [Locale]
    }

    private func loadContract() throws -> Contract {
        // MokunCompanionTests → ios-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/composer-merge.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    func testEveryRestoredCaseOfTheContract() throws {
        for item in try loadContract().restored {
            XCTAssertEqual(ComposerTextMerge.restored(rejected: item.rejected, current: item.current), item.expected, item.name)
        }
    }

    func testEveryEditCaseOfTheContract() throws {
        for item in try loadContract().editReplacesDraft {
            XCTAssertEqual(ComposerTextMerge.editReplacesDraft(item.text, editing: item.editing), item.expected, item.name)
        }
    }

    func testEveryDictationScriptOfTheContract() throws {
        for script in try loadContract().dictation {
            var merge = DictationMerge(base: script.base)
            for (index, step) in script.steps.enumerated() {
                XCTAssertEqual(
                    merge.apply(transcript: step.transcript, currentText: step.current), step.expected,
                    "\(script.name), step \(index + 1)")
            }
        }
    }

    func testEveryRecognizerLocaleOfTheContract() throws {
        for item in try loadContract().recognizerLocale {
            XCTAssertEqual(RecognizerLocale.pick(preferred: item.preferred, supported: item.supported), item.expected, item.name)
        }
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

    @MainActor
    func testAReturnedDraftWaitsForItsChatAndIsTakenOnce() {
        let drafts = ReturnedDrafts()
        drafts.put(ReturnedDraft(text: "first", notice: "busy"), for: "s1")
        drafts.put(ReturnedDraft(text: "second", notice: "still busy"), for: "s1")
        XCTAssertNil(drafts.take("s2"))
        let taken = drafts.take("s1")
        XCTAssertEqual(taken?.text, "first\nsecond")
        XCTAssertEqual(taken?.notice, "still busy")
        XCTAssertNil(drafts.take("s1"))
    }

    func testReturnedFilesKeepTheirUploadOnlyForTheChatThatTookIt() {
        var file = DraftAttachment(filename: "plan.txt", data: Data("x".utf8))
        file.uploadedId = "up-1"
        let returned = ReturnedDraft(text: "see file", notice: "no", files: [file], uploadedChatId: "chat-1")
        XCTAssertEqual(returned.files(for: "chat-1").map(\.uploadedId), ["up-1"])
        XCTAssertEqual(returned.files(for: nil).map(\.uploadedId), [nil])
    }
}
