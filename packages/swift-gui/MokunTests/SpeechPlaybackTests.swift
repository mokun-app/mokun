import MokunGUIKit
import XCTest
@testable import Mokun

final class SpeechPlaybackTests: XCTestCase {
    func testAChunkIsPlayedWhenItsLastBufferFinishedAndTheRuntimeClosedIt() {
        var ledger = SpeechChunkLedger()
        ledger.scheduled("1.0.0")
        ledger.scheduled("1.0.0")
        XCTAssertFalse(ledger.finished("1.0.0"))
        XCTAssertFalse(ledger.closed("1.0.0"), "one buffer is still playing")
        XCTAssertTrue(ledger.finished("1.0.0"))
    }

    func testAChunkClosedAfterItsBuffersPlayedCompletesAtTheClosingFrame() {
        var ledger = SpeechChunkLedger()
        ledger.scheduled("r.0")
        XCTAssertFalse(ledger.finished("r.0"), "not closed yet: more audio may follow")
        XCTAssertTrue(ledger.closed("r.0"))
    }

    func testResetForgetsEveryChunk() {
        var ledger = SpeechChunkLedger()
        ledger.scheduled("1.0.0")
        ledger.reset()
        XCTAssertTrue(ledger.closed("1.0.0"), "nothing was scheduled after the reset")
    }

    func testOpenAndCallResultsReadTheRuntimeAnswers() {
        XCTAssertEqual(MokunAPIService.openResult(["success": true, "streamId": "s1"]), .opened(streamId: "s1"))
        XCTAssertEqual(
            MokunAPIService.openResult(["success": false, "code": "terms_required", "error": "Accept the terms."]),
            .refused(code: "terms_required", message: "Accept the terms.")
        )
        XCTAssertEqual(MokunAPIService.openResult(nil), .refused(code: "unavailable", message: "malformed_result"))
        XCTAssertEqual(
            MokunAPIService.callResult(["success": false, "code": "no_talk_session"]),
            TalkCallResult(success: false, code: "no_talk_session", message: nil)
        )
    }

    func testSpeechStatusDecodesTheWireShape() throws {
        let wire: [String: Any] = [
            "engines": ["supertonic": ["available": true], "kokoro-zh": ["available": false]],
            "recognition": ["available": false],
            "voices": [["id": "supertonic:F1", "engine": "supertonic", "sid": 0, "name": "F1", "gender": "female", "languages": ["en", "de"]]],
            "terms": ["version": 1, "accepted": false, "locale": "en", "title": "Terms", "text": "Intro\n- one"],
            "settings": ["voiceId": NSNull(), "speed": 1]
        ]
        let status: SpeechStatus = try IpcJSON.decode(wire)
        XCTAssertTrue(status.canSpeak)
        XCTAssertEqual(status.voices.first?.name, "F1")
        XCTAssertNil(status.settings.voiceId)
        XCTAssertFalse(status.terms.accepted)
    }

    func testVoicesFilterToTheTalkLanguage() {
        let multilingual = SpeechVoice(id: "supertonic:F1", engine: "supertonic", name: "F1", gender: "female", languages: ["en", "de", "fr", "es"])
        let chinese = SpeechVoice(id: "kokoro-zh:3", engine: "kokoro-zh", name: "zf_003", gender: "female", languages: ["zh"])
        XCTAssertEqual(SpeechVoiceLabel.voices([multilingual, chinese], speaking: "de-DE").map(\.id), ["supertonic:F1"])
        XCTAssertEqual(SpeechVoiceLabel.voices([multilingual, chinese], speaking: "zh-CN").map(\.id), ["kokoro-zh:3"])
        XCTAssertEqual(SpeechVoiceLabel.voices([multilingual, chinese], speaking: "xx").count, 2)
    }

    func testTalkSubmitResultCarriesTheQueuedFlag() {
        XCTAssertTrue(MokunAPIService.callResult(["success": true, "queued": true]).queued)
        XCTAssertFalse(MokunAPIService.callResult(["success": true]).queued)
    }
}
