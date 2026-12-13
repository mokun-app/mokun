import XCTest
@testable import Mokun

@MainActor
private final class FakeOfficePack: OfficePackManaging {
    var current: OfficePackStatus
    var installs = 0

    init(_ status: OfficePackStatus) { current = status }

    func officeRenderingPack() async throws -> OfficePackStatus { current }
    func installOfficeRenderingPack() async throws -> OfficePackStatus {
        installs += 1
        current = OfficePackStatus(supported: true, installed: true, version: current.version, downloadBytes: current.downloadBytes, diskBytes: current.diskBytes, installing: false, systemSoffice: nil, received: nil, total: nil, error: nil)
        return current
    }
    func removeOfficeRenderingPack() async throws -> OfficePackStatus { current }
}

@MainActor
final class OfficePackSettingsModelTests: XCTestCase {
    private func status(installed: Bool = false, installing: Bool = false, received: Int? = nil, error: String? = nil) -> OfficePackStatus {
        OfficePackStatus(supported: true, installed: installed, version: "26.8.0", downloadBytes: 298_773_447, diskBytes: 843_000_000, installing: installing, systemSoffice: nil, received: received, total: installing ? 298_773_447 : nil, error: error)
    }

    func testASystemLibreOfficeIsNamedAndOffersNoDownload() {
        let unsupported = OfficePackStatus(supported: false, installed: false, version: "26.8.0", downloadBytes: 0, diskBytes: 0, installing: false, systemSoffice: "/usr/bin/soffice", received: nil, total: nil, error: nil)
        XCTAssertTrue(OfficePackSettingsModel.usesSystem(unsupported))
        XCTAssertEqual(OfficePackSettingsModel.stateLine(unsupported), "Uses the LibreOffice installed on this Mac.")
        let neither = OfficePackStatus(supported: false, installed: false, version: "26.8.0", downloadBytes: 0, diskBytes: 0, installing: false, systemSoffice: nil, received: nil, total: nil, error: nil)
        XCTAssertFalse(OfficePackSettingsModel.usesSystem(neither))
        XCTAssertTrue(OfficePackSettingsModel.stateLine(neither).hasPrefix("No download for this Mac."))
    }

    func testCopyNamesBothSizesAndTheState() {
        XCTAssertTrue(OfficePackSettingsModel.costLine(status()).hasPrefix("Download "))
        XCTAssertTrue(OfficePackSettingsModel.costLine(status()).contains("on disk"))
        XCTAssertEqual(OfficePackSettingsModel.stateLine(status()), "Not installed.")
        XCTAssertEqual(OfficePackSettingsModel.stateLine(status(installed: true)), "Installed (LibreOffice 26.8.0).")
        XCTAssertTrue(OfficePackSettingsModel.stateLine(status(installing: true, received: 149_386_723)).hasPrefix("Downloading… 50 %"))
        XCTAssertEqual(OfficePackSettingsModel.stateLine(status(error: "checksum")), "The last install failed: checksum")
    }

    func testLoadingNeverInstallsAndInstallRunsOnlyWhenAsked() async throws {
        let api = FakeOfficePack(status())
        let model = OfficePackSettingsModel()
        model.load(api)
        await waitUntil("model.status != nil") { model.status != nil }
        XCTAssertEqual(api.installs, 0)
        XCTAssertEqual(model.status?.installed, false)
        model.install(api)
        await waitUntil("model.status?.installed == true") { model.status?.installed == true }
        XCTAssertEqual(api.installs, 1)
        XCTAssertEqual(model.status?.installed, true)
    }
}
