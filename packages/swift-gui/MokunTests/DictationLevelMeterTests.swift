import XCTest
@testable import Mokun

final class DictationLevelMeterTests: XCTestCase {
    func testRMSOfAKnownSignal() {
        let samples: [Float] = [0.5, -0.5, 0.5, -0.5]
        let rms = samples.withUnsafeBufferPointer { DictationLevelMeter.rms($0) }
        XCTAssertEqual(rms, 0.5, accuracy: 0.0001)
        let empty = [Float]().withUnsafeBufferPointer { DictationLevelMeter.rms($0) }
        XCTAssertEqual(empty, 0)
    }

    func testNormalizedLevelIsClampedToTheDecibelWindow() {
        XCTAssertEqual(DictationLevelMeter.normalized(rms: 0), 0)
        XCTAssertEqual(DictationLevelMeter.normalized(rms: .nan), 0)
        XCTAssertEqual(DictationLevelMeter.normalized(rms: 0.0001), 0)  // -80 dB, below the floor
        XCTAssertEqual(DictationLevelMeter.normalized(rms: 1), 1)       // 0 dB, above the ceiling
        let mid = DictationLevelMeter.normalized(rms: 0.0316)           // about -30 dB
        XCTAssertGreaterThan(mid, 0.4)
        XCTAssertLessThan(mid, 0.6)
    }

    func testTheLevelRisesFasterThanItFalls() {
        var meter = DictationLevelMeter()
        _ = meter.ingest(rms: 1, at: 0)
        let afterLoud = meter.level
        XCTAssertGreaterThan(afterLoud, 0.5)
        _ = meter.ingest(rms: 0, at: 1)
        let afterQuiet = meter.level
        XCTAssertLessThan(afterQuiet, afterLoud)
        XCTAssertGreaterThan(afterQuiet, afterLoud * 0.5, "one quiet buffer must not drop the bars to the floor")
    }

    func testPublishingIsThrottled() {
        var meter = DictationLevelMeter()
        XCTAssertNotNil(meter.ingest(rms: 0.1, at: 10.00))
        XCTAssertNil(meter.ingest(rms: 0.1, at: 10.02))
        XCTAssertNil(meter.ingest(rms: 0.1, at: 10.04))
        XCTAssertNotNil(meter.ingest(rms: 0.1, at: 10.06))
    }
}

final class DictationPillFormattingTests: XCTestCase {
    func testElapsedReadsMinutesAndPaddedSeconds() {
        XCTAssertEqual(DictationElapsed.text(seconds: 0), "0:00")
        XCTAssertEqual(DictationElapsed.text(seconds: 7.9), "0:07")
        XCTAssertEqual(DictationElapsed.text(seconds: 65), "1:05")
        XCTAssertEqual(DictationElapsed.text(seconds: 600), "10:00")
        XCTAssertEqual(DictationElapsed.text(seconds: -3), "0:00")
    }

    func testWaveformPadsAShortHistoryWithSilence() {
        let heights = DictationWaveform.barHeights(history: [1])
        XCTAssertEqual(heights.count, DictationWaveform.barCount)
        XCTAssertEqual(heights.last, DictationWaveform.peakHeight)
        XCTAssertEqual(heights.first, DictationWaveform.restingHeight)
    }

    func testWaveformKeepsTheNewestLevelsAndClamps() {
        let history: [Float] = [0, 0, 0, 0, 0, 0, 0.5, 2]
        let heights = DictationWaveform.barHeights(history: history)
        XCTAssertEqual(heights.count, DictationWaveform.barCount)
        XCTAssertEqual(heights.last, DictationWaveform.peakHeight)
        XCTAssertGreaterThan(heights[heights.count - 2], DictationWaveform.restingHeight)
    }
}
