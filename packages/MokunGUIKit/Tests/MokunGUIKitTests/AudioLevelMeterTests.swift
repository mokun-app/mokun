import XCTest
@testable import MokunGUIKit

final class AudioLevelMeterTests: XCTestCase {
    func testSilenceAndLoudSpeechMapToTheEnds() {
        XCTAssertEqual(AudioLevelMeter.normalized(rms: 0), 0)
        XCTAssertEqual(AudioLevelMeter.normalized(rms: 1e-4), 0, "below the floor")
        XCTAssertEqual(AudioLevelMeter.normalized(rms: 0.5), 1, "above the ceiling")
        XCTAssertEqual(AudioLevelMeter.normalized(rms: .nan), 0)
    }

    func testRmsOfAConstantSignal() {
        let samples: [Float] = [0.5, -0.5, 0.5, -0.5]
        let rms = samples.withUnsafeBufferPointer { AudioLevelMeter.rms($0) }
        XCTAssertEqual(rms, 0.5, accuracy: 1e-6)
        XCTAssertEqual([Float]().withUnsafeBufferPointer { AudioLevelMeter.rms($0) }, 0)
    }

    func testLevelRisesFastFallsSlowAndPublishesAtTheInterval() throws {
        var meter = AudioLevelMeter()
        let first = try XCTUnwrap(meter.ingest(rms: 0.2, at: 0))
        XCTAssertGreaterThan(first, 0)
        XCTAssertNil(meter.ingest(rms: 0.2, at: 0.01), "inside the publish interval")
        let rose = try XCTUnwrap(meter.ingest(rms: 0.2, at: 0.06))
        XCTAssertGreaterThan(rose, first)
        let fell = try XCTUnwrap(meter.ingest(rms: 0, at: 0.12))
        XCTAssertLessThan(fell, rose)
        XCTAssertGreaterThan(fell, rose * 0.8, "release is slower than attack")
    }
}
