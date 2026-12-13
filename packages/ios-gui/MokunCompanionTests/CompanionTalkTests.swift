import MokunGUIKit
import AVFoundation
import XCTest
@testable import MokunCompanion

/// The phone's side of talk mode: the stream failure reading, the audio route's echo decision, the
/// recognition window and the talk stamp. The shared turn-taking decisions are tested in MokunGUIKit.
final class CompanionTalkTests: XCTestCase {
    // MARK: - Stream

    func testOnlyTransientFailuresAreRetried() {
        XCTAssertTrue(TalkStreamRecovery.isRetryable(URLError(.networkConnectionLost)))
        XCTAssertTrue(TalkStreamRecovery.isRetryable(SpeechStreamReader.Failure.status(409)))
        XCTAssertTrue(TalkStreamRecovery.isRetryable(SpeechStreamReader.Failure.status(503)))
        XCTAssertFalse(TalkStreamRecovery.isRetryable(SpeechStreamReader.Failure.status(404)))
        XCTAssertFalse(TalkStreamRecovery.isRetryable(PinnedStreamError.certificateMismatch))
    }

    // MARK: - Audio route

    private func route(output: TalkRoute.Output, builtInMic: Bool = true, same: Bool = false) -> TalkRoute {
        TalkRoute(inputUID: "in", outputUID: same ? "in" : "out", inputBuiltIn: builtInMic, output: output)
    }

    func testHeadphonesIsolateThePlaybackAndASpeakerDoesNot() {
        XCTAssertTrue(route(output: .wired).isolatesPlayback)
        XCTAssertTrue(route(output: .bluetooth).isolatesPlayback)
        XCTAssertFalse(route(output: .builtIn).isolatesPlayback)
        XCTAssertFalse(route(output: .other).isolatesPlayback)
        XCTAssertFalse(route(output: .usb).isolatesPlayback, "a USB speaker is not the microphone's device")
        XCTAssertTrue(route(output: .usb, same: true).isolatesPlayback, "a USB headset is both")
    }

    func testPortsMapToTheirOutputKind() {
        XCTAssertEqual(TalkRoute.output(of: .builtInSpeaker), .builtIn)
        XCTAssertEqual(TalkRoute.output(of: .builtInReceiver), .builtIn)
        XCTAssertEqual(TalkRoute.output(of: .bluetoothHFP), .bluetooth)
        XCTAssertEqual(TalkRoute.output(of: .airPlay), .other)
    }

    func testIsolatedPlaybackTakesOnePlainAttempt() {
        XCTAssertEqual(TalkAudioPlan.attempts(isolatedPlayback: true), [false])
        XCTAssertEqual(TalkAudioPlan.attempts(isolatedPlayback: false), [true, false])
    }

    func testTalkListensWhilePlayingOnlyWhereTheEchoIsGone() {
        XCTAssertTrue(TalkAudioPlan.listensWhilePlaying(voiceProcessing: true, route: route(output: .builtIn)))
        XCTAssertFalse(TalkAudioPlan.listensWhilePlaying(voiceProcessing: false, route: route(output: .builtIn)))
        XCTAssertFalse(TalkAudioPlan.listensWhilePlaying(voiceProcessing: true, route: route(output: .other)))
        XCTAssertFalse(TalkAudioPlan.listensWhilePlaying(voiceProcessing: true, route: route(output: .builtIn, builtInMic: false)))
        XCTAssertTrue(TalkAudioPlan.listensWhilePlaying(voiceProcessing: false, route: route(output: .bluetooth)))
    }

    func testTheGraphIsRebuiltWhenItsEngineOrRouteChanged() {
        XCTAssertFalse(TalkAudioPlan.needsRebuild(engineRunning: true, builtFor: "a", now: "a", inputRateChanged: false))
        XCTAssertTrue(TalkAudioPlan.needsRebuild(engineRunning: false, builtFor: "a", now: "a", inputRateChanged: false))
        XCTAssertTrue(TalkAudioPlan.needsRebuild(engineRunning: true, builtFor: "a", now: "b", inputRateChanged: false))
        XCTAssertTrue(TalkAudioPlan.needsRebuild(engineRunning: true, builtFor: "a", now: "a", inputRateChanged: true))
    }

    // MARK: - Recognition

    func testWordsBeforeTheHandOverAreLeftOut() {
        let runs = [
            TalkResultWindow.Run(text: "hello ", start: 1.0),
            TalkResultWindow.Run(text: "again", start: 4.2),
            TalkResultWindow.Run(text: "!", start: nil)
        ]
        XCTAssertEqual(TalkResultWindow.text(of: runs, startingAt: nil), "hello again!")
        XCTAssertEqual(TalkResultWindow.text(of: runs, startingAt: 4.0), "again!")
    }

    func testAnInstalledModelOfTheSameLanguageBeatsAnotherRegion() {
        let installed = [Locale(identifier: "en-US"), Locale(identifier: "de-DE"), Locale(identifier: "de-AT")]
        XCTAssertEqual(TalkRecognitionLocale.installedMatch(for: Locale(identifier: "de-AT"), in: installed)?.identifier(.bcp47), "de-AT")
        XCTAssertEqual(TalkRecognitionLocale.installedMatch(for: Locale(identifier: "de-CH"), in: installed)?.identifier(.bcp47), "de-DE")
        XCTAssertNil(TalkRecognitionLocale.installedMatch(for: Locale(identifier: "fr-FR"), in: installed))
    }

    func testChineseIsSpokenByTheChineseEngine() {
        XCTAssertEqual(SpeechVoiceMap.engine(forLanguage: "zh-Hans-CN"), .kokoroChinese)
        XCTAssertEqual(SpeechVoiceMap.engine(forLanguage: "de-DE"), .supertonic)
    }

    // MARK: - Chat

    func testTheTalkStampDecodesFromAMessage() throws {
        let json = #"{"id":"u1","role":"user","text":"Hallo","talk":{"startedAt":1700000000000}}"#
        let decoded = try JSONDecoder().decode(ChatMessage.self, from: Data(json.utf8))
        XCTAssertEqual(decoded.talk?.startedAt, 1_700_000_000_000)
        let plain = try JSONDecoder().decode(ChatMessage.self, from: Data(#"{"id":"u2","role":"user"}"#.utf8))
        XCTAssertNil(plain.talk)
    }

    func testTheTalkButtonNeedsAConnectedMacThatServesAVoice() throws {
        let status = try JSONDecoder().decode(SpeechStatus.self, from: Data("""
        {"engines":{"supertonic":{"available":true},"kokoro-zh":{"available":false}},"voices":[],
         "terms":{"version":1,"accepted":true,"title":"t","text":"x"},"settings":{"voiceId":null,"speed":1}}
        """.utf8))
        let none = try JSONDecoder().decode(SpeechStatus.self, from: Data("""
        {"engines":{"supertonic":{"available":false}},"voices":[],
         "terms":{"version":1,"accepted":true,"title":"t","text":"x"},"settings":{"voiceId":null,"speed":1}}
        """.utf8))
        XCTAssertTrue(TalkAvailability.canTalk(status: status, connected: true) == TalkRecognitionSession.isSupported)
        XCTAssertFalse(TalkAvailability.canTalk(status: status, connected: false))
        XCTAssertFalse(TalkAvailability.canTalk(status: none, connected: true))
        XCTAssertFalse(TalkAvailability.canTalk(status: nil, connected: true))
    }
}
