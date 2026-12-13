import CoreAudio
import XCTest
@testable import Mokun

final class AudioTransportTests: XCTestCase {
    func testCoreAudioTransportTypesMapToTheDeviceFact() {
        typealias Transport = VoiceService.AudioTransport
        XCTAssertEqual(Transport(coreAudioTransportType: kAudioDeviceTransportTypeBuiltIn), .builtIn)
        XCTAssertEqual(Transport(coreAudioTransportType: kAudioDeviceTransportTypeUSB), .usb)
        XCTAssertEqual(Transport(coreAudioTransportType: kAudioDeviceTransportTypeBluetoothLE), .bluetooth)
        XCTAssertEqual(Transport(coreAudioTransportType: kAudioDeviceTransportTypeAirPlay), .airPlay)
        XCTAssertEqual(Transport(coreAudioTransportType: kAudioDeviceTransportTypeDisplayPort), .display)
        XCTAssertEqual(
            Transport(coreAudioTransportType: kAudioDeviceTransportTypeContinuityCaptureWireless),
            .continuity
        )
        XCTAssertEqual(Transport(coreAudioTransportType: kAudioDeviceTransportTypeAggregate), .virtual)
        XCTAssertEqual(Transport(coreAudioTransportType: 0), .other)
    }
}
