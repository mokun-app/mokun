import XCTest
@testable import MokunGUIKit

final class TalkTurnPolicyTests: XCTestCase {
    func testBackchannelOverTheAnswerIsDroppedAndRealSpeechIsABargeIn() {
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "mhm", phase: "speaking"), .drop)
        XCTAssertFalse(TalkTurnPolicy.isBargeIn(text: "mhm", phase: "speaking"))
        XCTAssertTrue(TalkTurnPolicy.isBargeIn(text: "wait, only Thursday", phase: "speaking"))
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "wait, only Thursday", phase: "speaking"), .submit)
    }

    func testShortTextIsAnUtteranceWhenNothingIsSpoken() {
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "okay then", phase: "listening"), .submit)
        XCTAssertFalse(TalkTurnPolicy.isBargeIn(text: "a long enough sentence", phase: "thinking"))
    }

    func testDenseScriptsWeighMoreSoTheFloorMeansTheSameAmountOfSpeech() {
        XCTAssertEqual(TalkTurnPolicy.latinEquivalentLength("abc def"), 6)
        XCTAssertEqual(TalkTurnPolicy.latinEquivalentLength("今日は"), 9)
        XCTAssertTrue(TalkTurnPolicy.isBargeIn(text: "ちょっと待って", phase: "speaking"))
    }

    func testAFinalResultIsHandedOnSoonerThanAVolatileTail() {
        XCTAssertLessThan(TalkTurnPolicy.submitDelay(isFinal: true), TalkTurnPolicy.submitDelay(isFinal: false))
    }

    func testNoiseIsDroppedUnlessItAnswersAQuestion() {
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "you", phase: "listening"), .drop)
        XCTAssertEqual(TalkTurnPolicy.verdict(text: " . ", phase: "listening", afterQuestion: true), .drop)
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "…?!", phase: "listening"), .drop)
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "ja", phase: "listening"), .drop)
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "ja", phase: "listening", afterQuestion: true), .submit)
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "はい", phase: "listening"), .submit)
        XCTAssertTrue(TalkTurnPolicy.endsWithQuestion("Soll ich das tun? "))
        XCTAssertTrue(TalkTurnPolicy.endsWithQuestion("これでいいですか？"))
        XCTAssertFalse(TalkTurnPolicy.endsWithQuestion("Erledigt."))
        XCTAssertFalse(TalkTurnPolicy.endsWithQuestion(nil))
    }

    func testPlaybackStartsOnceAHeadStartIsQueuedOrTheChunkIsComplete() {
        XCTAssertFalse(TalkTurnPolicy.shouldStartPlayback(bufferedSeconds: 0.05, chunkClosed: false))
        XCTAssertTrue(TalkTurnPolicy.shouldStartPlayback(bufferedSeconds: TalkTurnPolicy.startBuffer, chunkClosed: false))
        XCTAssertTrue(TalkTurnPolicy.shouldStartPlayback(bufferedSeconds: 0.02, chunkClosed: true))
    }

    func testParagraphsSplitOnlyAtLineBreaksAndKeepTheirOffsets() {
        let text = "Eins zwei.\n\n  Drei vier. Fünf.\nSechs"
        let paragraphs = TalkCaptions.paragraphs(of: text)
        XCTAssertEqual(paragraphs.map(\.text), ["Eins zwei.", "Drei vier. Fünf.", "Sechs"])
        for paragraph in paragraphs {
            let units = Array(text.utf16)
            XCTAssertEqual(String(decoding: units[paragraph.range], as: UTF16.self), paragraph.text)
        }
    }

    func testTheCurrentSpanEndsOnWordEndsAndFollowsTheHeardMark() {
        let text = "Version 0.23.6 vom 1. Dezember ist da. Mehr folgt"
        let units = Array(text.utf16)
        let midWord = (text.range(of: "Dezember")!.lowerBound.utf16Offset(in: text)) + 3
        let first = TalkCaptions.currentSpan(text: text, boundaries: [midWord, 38], heardEnd: 0)!
        XCTAssertEqual(String(decoding: units[first], as: UTF16.self), "Version 0.23.6 vom 1. Dezember")
        let second = TalkCaptions.currentSpan(text: text, boundaries: [midWord, 38], heardEnd: midWord)!
        XCTAssertEqual(String(decoding: units[second], as: UTF16.self), " ist da.")
        let tail = TalkCaptions.currentSpan(text: text, boundaries: [midWord, 38], heardEnd: 38)!
        XCTAssertEqual(String(decoding: units[tail], as: UTF16.self), " Mehr folgt")
        XCTAssertNil(TalkCaptions.currentSpan(text: text, boundaries: [midWord], heardEnd: units.count))
    }

    func testSplitCutsAParagraphIntoHeardCurrentAndUpcoming() {
        let text = "Alpha beta.\nGamma delta epsilon."
        let paragraph = TalkCaptions.paragraphs(of: text)[1]
        let from = paragraph.range.lowerBound + 5
        let parts = TalkCaptions.split(paragraph, from: from, to: from + 6)
        XCTAssertEqual([parts.before, parts.within, parts.after], ["Gamma", " delta", " epsilon."])
        XCTAssertEqual(TalkCaptions.split(paragraph, from: 0, to: 4).within, "")
    }

    func testChunkIdsOfOneStretchShareASegmentKey() {
        XCTAssertEqual(TalkTurnPolicy.segmentKey(chunkId: "3.1.0"), "3.1")
        XCTAssertEqual(TalkTurnPolicy.segmentKey(chunkId: "3.1.7"), "3.1")
        XCTAssertNotEqual(TalkTurnPolicy.segmentKey(chunkId: "3.2.0"), "3.1")
    }

    private func feed(_ detector: inout UtteranceEndDetector, level: Float, from start: Double, seconds: Double) -> Double {
        var time = start
        while time < start + seconds {
            detector.ingest(level: level, at: time)
            time += 0.05
        }
        return time
    }

    func testUtteranceEndsAfterQuietFollowingSpeech() {
        var detector = UtteranceEndDetector()
        var time = feed(&detector, level: 0.03, from: 0, seconds: 0.5)
        time = feed(&detector, level: 0.6, from: time, seconds: 0.8)
        XCTAssertFalse(detector.isUtteranceOver)
        time = feed(&detector, level: 0.03, from: time, seconds: 0.4)
        XCTAssertFalse(detector.isUtteranceOver)
        _ = feed(&detector, level: 0.03, from: time, seconds: 0.3)
        XCTAssertTrue(detector.isUtteranceOver)
        detector.reset()
        XCTAssertFalse(detector.isUtteranceOver)
    }

    func testAShortClickDoesNotEndAnUtteranceAndOldNoiseGoesStale() {
        var detector = UtteranceEndDetector()
        var time = feed(&detector, level: 0.03, from: 0, seconds: 0.5)
        time = feed(&detector, level: 0.7, from: time, seconds: 0.1)
        time = feed(&detector, level: 0.03, from: time, seconds: 1)
        XCTAssertFalse(detector.isUtteranceOver)
        var speech = UtteranceEndDetector()
        time = feed(&speech, level: 0.6, from: 0, seconds: 0.5)
        time = feed(&speech, level: 0.03, from: time, seconds: 0.7)
        XCTAssertTrue(speech.isUtteranceOver)
        _ = feed(&speech, level: 0.03, from: time, seconds: 3)
        XCTAssertFalse(speech.isUtteranceOver)
    }

    func testSteadyRoomNoiseIsNotVoice() {
        var detector = UtteranceEndDetector()
        _ = feed(&detector, level: 0.3, from: 0, seconds: 3)
        XCTAssertFalse(detector.isUtteranceOver)
    }

    func testInputClosesOnlyWithoutEchoCancellation() {
        XCTAssertEqual(TalkTurnPolicy.inputClosedUntil(echoCancelling: true, playing: true, now: 100), 0)
        XCTAssertEqual(TalkTurnPolicy.inputClosedUntil(echoCancelling: false, playing: true, now: 100), .infinity)
        XCTAssertEqual(
            TalkTurnPolicy.inputClosedUntil(echoCancelling: false, playing: false, now: 100), 100 + TalkTurnPolicy.echoTail
        )
    }

    func testAShortFinalResultStopsTheVoiceOnlyWithEchoCancellation() {
        XCTAssertTrue(TalkTurnPolicy.isBargeIn(text: "stopp", phase: "speaking", isFinal: true, fullDuplex: true))
        XCTAssertFalse(TalkTurnPolicy.isBargeIn(text: "stopp", phase: "speaking", isFinal: false, fullDuplex: true), "a partial may be the answer's own tail")
        XCTAssertFalse(TalkTurnPolicy.isBargeIn(text: "stopp", phase: "speaking", isFinal: true, fullDuplex: false))
        XCTAssertFalse(TalkTurnPolicy.isBargeIn(text: "mhm", phase: "speaking", isFinal: true, fullDuplex: true), "below the noise floor")
        XCTAssertFalse(TalkTurnPolicy.isBargeIn(text: "...", phase: "speaking", isFinal: true, fullDuplex: true), "no letters")
        XCTAssertFalse(TalkTurnPolicy.isBargeIn(text: "stopp", phase: "thinking", isFinal: true, fullDuplex: true))
    }

    func testAnUtteranceThatAlreadyStoppedTheVoiceIsATurnWhateverItsLength() {
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "stopp", phase: "speaking"), .drop)
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "stopp", phase: "speaking", bargedIn: true), .submit)
        XCTAssertEqual(TalkTurnPolicy.verdict(text: "ok", phase: "speaking", bargedIn: true), .drop, "noise stays noise")
    }

    func testTheTurnComesFromTheLeadingNumberOfAChunkOrCueId() {
        XCTAssertEqual(TalkTurnPolicy.turn(ofChunkId: "12.3.0"), 12)
        XCTAssertEqual(TalkTurnPolicy.turn(ofChunkId: "7.c.0"), 7)
        XCTAssertNil(TalkTurnPolicy.turn(ofChunkId: "r.0"))
        XCTAssertNil(TalkTurnPolicy.turn(ofChunkId: ""))
    }

    func testFramesOfAnInterruptedTurnAreStaleButTheNextTurnIsNot() {
        XCTAssertTrue(TalkTurnPolicy.isStale(chunkId: "4.0.2", interruptedTurn: 4))
        XCTAssertTrue(TalkTurnPolicy.isStale(chunkId: "3.c.0", interruptedTurn: 4))
        XCTAssertFalse(TalkTurnPolicy.isStale(chunkId: "5.0.0", interruptedTurn: 4))
        XCTAssertFalse(TalkTurnPolicy.isStale(chunkId: "4.0.0", interruptedTurn: nil))
        XCTAssertFalse(TalkTurnPolicy.isStale(chunkId: "r.0", interruptedTurn: 4))
    }

    func testReconnectsStayInsideTheRuntimesGraceWindow() {
        var elapsed = Duration.zero
        var attempts = 0
        while let pause = TalkStreamRecovery.delay(beforeAttempt: attempts, elapsed: elapsed) {
            elapsed += pause
            attempts += 1
        }
        XCTAssertGreaterThanOrEqual(attempts, 3)
        XCTAssertLessThanOrEqual(elapsed, TalkStreamRecovery.graceWindow - TalkStreamRecovery.safetyMargin)
        XCTAssertNil(TalkStreamRecovery.delay(beforeAttempt: 0, elapsed: .seconds(19)))
    }

    func testOnlyAbnormalRuntimeEndingsCarryANotice() {
        for reason in ["done", "stopped", "cancelled"] { XCTAssertNil(TalkStreamRecovery.endNotice(reason: reason)) }
        for reason in ["failed", "overflow", "client_disconnected", "idle", "unavailable"] {
            XCTAssertNotNil(TalkStreamRecovery.endNotice(reason: reason), reason)
        }
    }

    func testALateRepeatOfTheLastHandOverIsNoNewTurn() {
        let last = "Wie wird das Wetter morgen in Heidelberg?"
        XCTAssertTrue(TalkRepeatGuard.isEcho("wie wird das Wetter morgen in Heidelberg", of: last, after: .seconds(1)))
        XCTAssertTrue(TalkRepeatGuard.isEcho("morgen in Heidelberg?", of: last, after: .seconds(1)))
        XCTAssertFalse(TalkRepeatGuard.isEcho("Und übermorgen?", of: last, after: .seconds(1)))
        XCTAssertFalse(TalkRepeatGuard.isEcho(last, of: last, after: .seconds(30)))
    }

    func testOnlyTransientStreamFailuresAreRetried() {
        XCTAssertTrue(TalkStreamRecovery.isRetryable(URLError(.networkConnectionLost), httpStatus: nil))
        XCTAssertTrue(TalkStreamRecovery.isRetryable(URLError(.badServerResponse), httpStatus: 409))
        XCTAssertTrue(TalkStreamRecovery.isRetryable(URLError(.badServerResponse), httpStatus: 503))
        XCTAssertFalse(TalkStreamRecovery.isRetryable(URLError(.badServerResponse), httpStatus: 404))
        XCTAssertFalse(TalkStreamRecovery.isRetryable(CancellationError(), httpStatus: nil))
    }

    func testOneDividerPerSessionOnItsFirstMessage() {
        let start = 1_700_000_000_000.0
        let entries: [TalkSessionDivider.Entry] = [
            .init(id: "u0", startedAt: nil, createdAt: start - 5_000),
            .init(id: "u1", startedAt: start, createdAt: start + 1_000),
            .init(id: "a1", startedAt: start, createdAt: start + 150_000),
            .init(id: "u2", startedAt: start + 3_900_000, createdAt: start + 4_000_000),
            .init(id: "a2", startedAt: start + 3_900_000, createdAt: start + 4_030_000)
        ]
        let titles = TalkSessionDivider.titles(for: entries)
        XCTAssertEqual(Set(titles.keys), ["u1", "u2"])
        XCTAssertEqual(titles["u1"], TalkSessionDivider.title(minutes: 3))
        XCTAssertEqual(titles["u2"], TalkSessionDivider.title(minutes: 3))
    }

    func testAConversationLastsAtLeastOneMinute() {
        XCTAssertEqual(TalkSessionDivider.minutes(startedAt: 1_700_000_000_000, lastAt: 1_700_000_000_500), 1)
        XCTAssertEqual(TalkSessionDivider.minutes(startedAt: 1_700_000_000_000, lastAt: 1_700_000_061_000), 2)
    }
}
