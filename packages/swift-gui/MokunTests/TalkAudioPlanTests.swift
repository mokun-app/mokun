import AVFoundation
import Speech
import MokunGUIKit
import XCTest
@testable import Mokun

final class TalkAudioPlanTests: XCTestCase {
    func testEarconIsASoftShortTickThatStartsAndEndsAtZero() {
        let samples = TalkEarcon.samples(sampleRate: 48_000)
        XCTAssertEqual(samples.count, Int(TalkEarcon.duration * 48_000))
        XCTAssertLessThanOrEqual(samples.map { abs($0) }.max() ?? 1, TalkEarcon.peak)
        XCTAssertLessThan(abs(samples[0]), 0.001)
        XCTAssertLessThan(abs(samples[samples.count - 1]), 0.001)
    }

    func testPlaybackThroughHeadphonesNeedsNoVoiceProcessing() {
        XCTAssertTrue(TalkAudioPlan.isolatesPlayback(transport: .bluetooth, isHeadphoneJack: false, sharesDeviceWithInput: false))
        XCTAssertTrue(TalkAudioPlan.isolatesPlayback(transport: .builtIn, isHeadphoneJack: true, sharesDeviceWithInput: false))
        XCTAssertFalse(TalkAudioPlan.isolatesPlayback(transport: .builtIn, isHeadphoneJack: false, sharesDeviceWithInput: false))
        XCTAssertTrue(TalkAudioPlan.isolatesPlayback(transport: .usb, isHeadphoneJack: false, sharesDeviceWithInput: true))
        XCTAssertFalse(TalkAudioPlan.isolatesPlayback(transport: .usb, isHeadphoneJack: false, sharesDeviceWithInput: false))
        XCTAssertEqual(
            TalkAudioPlan.attempts(hasChosenInput: false, systemUID: "sys", chosenUID: nil, failed: [], isolatedPlayback: true),
            [.init(usesChosenInput: false, voiceProcessing: false)]
        )
        XCTAssertNotEqual(
            TalkAudioPlan.pairKey(input: "mic", output: "speakers", role: "system-input"),
            TalkAudioPlan.pairKey(input: "mic", output: "airpods", role: "system-input")
        )
    }

    func testFeederClosesWhileMutedOrUntilItsDeadline() throws {
        let format = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: 16_000, channels: 1))
        let (_, continuation) = AsyncStream<AnalyzerInput>.makeStream()
        let feeder = SpeechInputFeeder(micFormat: format, targetFormat: format, continuation: continuation)
        XCTAssertFalse(feeder.isClosed)
        feeder.closedUntil = .infinity
        XCTAssertTrue(feeder.isClosed)
        feeder.closedUntil = ProcessInfo.processInfo.systemUptime - 1
        XCTAssertFalse(feeder.isClosed)
        feeder.isMuted = true
        XCTAssertTrue(feeder.isClosed)
    }

    func testFeederHearsChannelZeroOfAMultichannelInput() async throws {
        // The shape voice processing reports on macOS: 18 discrete channels, the voice on channel 0.
        let layout = try XCTUnwrap(AVAudioChannelLayout(layoutTag: kAudioChannelLayoutTag_DiscreteInOrder | 18))
        let mic = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48_000, interleaved: false, channelLayout: layout)
        let target = try XCTUnwrap(AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true))
        let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: mic, frameCapacity: 4_800))
        buffer.frameLength = 4_800
        let channels = try XCTUnwrap(buffer.floatChannelData)
        for channel in 0..<Int(mic.channelCount) {
            for frame in 0..<4_800 {
                channels[channel][frame] = channel == 0 ? 0.5 * sin(Float(frame) * 2 * .pi * 440 / 48_000) : 0
            }
        }
        let (stream, continuation) = AsyncStream<AnalyzerInput>.makeStream()
        let feeder = SpeechInputFeeder(micFormat: mic, targetFormat: target, continuation: continuation)
        feeder.append(buffer)
        feeder.finish()
        var iterator = stream.makeAsyncIterator()
        let next = await iterator.next()
        let converted = try XCTUnwrap(next).buffer
        XCTAssertTrue(SpeechInputFeeder.hasAudibleSignal(converted))
    }

    // MARK: Audio plan and languages

    func testAudioPlanSkipsInputsThatFailedVoiceProcessingButKeepsTheLastAttempt() {
        XCTAssertEqual(
            TalkAudioPlan.attempts(hasChosenInput: false, systemUID: "sys", chosenUID: nil, failed: []),
            [.init(usesChosenInput: false, voiceProcessing: true), .init(usesChosenInput: false, voiceProcessing: false)]
        )
        XCTAssertEqual(
            TalkAudioPlan.attempts(hasChosenInput: false, systemUID: "sys", chosenUID: nil, failed: ["sys"]),
            [.init(usesChosenInput: false, voiceProcessing: false)]
        )
        XCTAssertEqual(
            TalkAudioPlan.attempts(hasChosenInput: true, systemUID: "sys", chosenUID: "usb", failed: ["usb"]),
            [.init(usesChosenInput: true, voiceProcessing: false)]
        )
    }

    func testTalkListensWhilePlayingOnlyWhereTheAnswerCannotReachTheMicrophone() {
        // Built-in microphone and speakers: voice processing removes the answer.
        XCTAssertTrue(TalkAudioPlan.listensWhilePlaying(voiceProcessing: true, isolatedPlayback: false, inputBuiltIn: true, outputTransport: .builtIn))
        // A USB microphone beside the built-in speakers still hears the answer through voice processing.
        XCTAssertFalse(TalkAudioPlan.listensWhilePlaying(voiceProcessing: true, isolatedPlayback: false, inputBuiltIn: false, outputTransport: .builtIn))
        XCTAssertFalse(TalkAudioPlan.listensWhilePlaying(voiceProcessing: false, isolatedPlayback: false, inputBuiltIn: true, outputTransport: .builtIn))
        // Headphones: nothing reaches the microphone, voice processing or not.
        XCTAssertTrue(TalkAudioPlan.listensWhilePlaying(voiceProcessing: false, isolatedPlayback: true, inputBuiltIn: false, outputTransport: .bluetooth))
    }

    func testAChosenMicrophoneIsNeverTradedForTheSystemInput() {
        // The system default is a silent virtual device; auto or the user picked a USB microphone.
        XCTAssertEqual(
            TalkAudioPlan.attempts(hasChosenInput: true, systemUID: "virtual", chosenUID: "usb", failed: []),
            [.init(usesChosenInput: true, voiceProcessing: true), .init(usesChosenInput: true, voiceProcessing: false)]
        )
        XCTAssertEqual(
            TalkAudioPlan.attempts(hasChosenInput: true, systemUID: "virtual", chosenUID: "usb", failed: ["virtual"]),
            [.init(usesChosenInput: true, voiceProcessing: true), .init(usesChosenInput: true, voiceProcessing: false)]
        )
    }

    func testOnlyAudioUnitFailuresCountAsVoiceProcessingFailures() {
        XCTAssertTrue(TalkAudioPlan.isVoiceProcessingFailure(NSError(domain: "com.apple.coreaudio.avfaudio", code: -10_875)))
        XCTAssertTrue(TalkAudioPlan.isVoiceProcessingFailure(NSError(domain: NSOSStatusErrorDomain, code: -10_875)))
        XCTAssertFalse(TalkAudioPlan.isVoiceProcessingFailure(SpeechRecognitionError.unavailable))
        XCTAssertFalse(TalkAudioPlan.isVoiceProcessingFailure(SpeechRecognitionError.noModel("de-DE")))
    }

    func testRememberedPairsAreRetriedOnAnotherSystemRelease() {
        XCTAssertNotEqual(
            TalkAudioPlan.pairKey(input: "mic", output: "speakers", role: "system-input", system: "Version 26.4"),
            TalkAudioPlan.pairKey(input: "mic", output: "speakers", role: "system-input", system: "Version 27.2")
        )
    }

    func testFailedInputsAreRemembered() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "TalkAudioPlanTests"))
        defer { defaults.removePersistentDomain(forName: "TalkAudioPlanTests") }
        TalkAudioPlan.remember(failed: ["a"], defaults)
        TalkAudioPlan.remember(failed: ["b", "a"], defaults)
        XCTAssertEqual(TalkAudioPlan.failedInputs(defaults), ["a", "b"])
    }

    func testAutomaticLanguageFollowsTheDeviceRegionThenThePreferredOrder() {
        let installed = ["en-US", "de-DE", "es-US", "fr-FR"]
        XCTAssertEqual(SpeechLanguageChoice.automatic(installed: installed, region: "DE", preferred: ["en-US"]), "de-DE")
        XCTAssertEqual(SpeechLanguageChoice.automatic(installed: installed, region: "US", preferred: ["es-US", "en-US"]), "es-US")
        XCTAssertEqual(SpeechLanguageChoice.automatic(installed: installed, region: "US", preferred: ["en-US"]), "en-US")
        XCTAssertNil(SpeechLanguageChoice.automatic(installed: installed, region: "JP", preferred: ["en-US"]))
        XCTAssertNil(SpeechLanguageChoice.automatic(installed: installed, region: nil, preferred: []))
    }

    func testLanguageMenuAddsTheCurrentOneAndSortsByName() {
        let names = ["de-DE": "German", "en-US": "English", "fr-FR": "French"]
        let menu = SpeechLanguageChoice.menu(installed: ["fr-FR", "en-US"], current: "de-DE") { names[$0] ?? $0 }
        XCTAssertEqual(menu, ["en-US", "fr-FR", "de-DE"].sorted { names[$0]! < names[$1]! })
        XCTAssertEqual(SpeechLanguageChoice.menu(installed: ["en-US"], current: "en-US") { $0 }, ["en-US"])
    }

    func testTheGraphIsRebuiltWhenTheEngineStoppedOrTheDevicesChanged() {
        XCTAssertFalse(TalkAudioPlan.needsRebuild(engineRunning: true, builtFor: "a|b", now: "a|b"))
        XCTAssertTrue(TalkAudioPlan.needsRebuild(engineRunning: false, builtFor: "a|b", now: "a|b"))
        XCTAssertTrue(TalkAudioPlan.needsRebuild(engineRunning: true, builtFor: "a|b", now: "a|c"))
    }

    func testOnlyTransientStreamFailuresAreRetried() {
        XCTAssertTrue(TalkStreamRecovery.isRetryable(URLError(.networkConnectionLost)))
        XCTAssertTrue(TalkStreamRecovery.isRetryable(APIError.httpStatus(409, "Conflict")))
        XCTAssertTrue(TalkStreamRecovery.isRetryable(APIError.httpStatus(503, "Unavailable")))
        XCTAssertFalse(TalkStreamRecovery.isRetryable(APIError.httpStatus(404, "Not Found")))
        XCTAssertFalse(TalkStreamRecovery.isRetryable(APIError.invalidURL))
    }

    func testAResultKeepsOnlyTheWordsAfterTheHandedOverAudio() {
        let runs: [SpeechResultWindow.Run] = [
            .init(text: "book a ", start: 0.2), .init(text: "flight ", start: 1.1), .init(text: "to Rome", start: 2.4)
        ]
        XCTAssertEqual(SpeechResultWindow.text(of: runs, startingAt: nil), "book a flight to Rome")
        XCTAssertEqual(SpeechResultWindow.text(of: runs, startingAt: 1.5), "to Rome")
        XCTAssertEqual(SpeechResultWindow.text(of: runs, startingAt: 3), "")
        XCTAssertEqual(SpeechResultWindow.text(of: [.init(text: "hi", start: nil)], startingAt: 3), "hi", "no time, no cut")
    }

    func testTheDebugLogDescribesTextByItsSizeOnly() {
        let described = TalkDebugLog.describe("my secret plan")
        XCTAssertEqual(described, "14 characters")
        XCTAssertFalse(described.contains("secret"))
    }

    func testReadAloudNamesTheLanguageOnlyWhenTheRecognizerIsSure() {
        XCTAssertEqual(
            VoiceService.spokenLanguage(of: "Die Fähre fährt um neun Uhr ab. Nimm eine warme Jacke mit, an Deck ist es windig."),
            "de"
        )
        XCTAssertEqual(
            VoiceService.spokenLanguage(of: "The ferry leaves at nine. Bring a warm coat, it gets windy on deck."),
            "en"
        )
        XCTAssertNil(VoiceService.spokenLanguage(of: "OK"))
    }
}
