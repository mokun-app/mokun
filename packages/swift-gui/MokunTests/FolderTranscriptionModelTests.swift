import XCTest
@testable import Mokun

@MainActor
final class FolderTranscriptionModelTests: XCTestCase {
    private func plan(files: Int = 3, duration: Int = 4_320, exact: Bool = true, estimate: Int = 260, enabled: Bool = false, available: Bool = true, truncated: Bool = false) -> FolderTranscriptionPlan {
        FolderTranscriptionPlan(
            folder: "/Users/x/Interviews", enabled: enabled, available: available, engine: available ? "helper" : nil,
            reason: available ? nil : "no speech engine", files: files, sizeBytes: 1_000_000, durationSeconds: duration,
            durationExact: exact, estimatedSeconds: estimate, examples: ["a.m4a"], truncated: truncated
        )
    }

    func testDurationAndSummaryCopy() {
        XCTAssertEqual(FolderTranscriptionModel.durationText(30), "under a minute")
        XCTAssertEqual(FolderTranscriptionModel.durationText(260), "4 min")
        XCTAssertEqual(FolderTranscriptionModel.durationText(4_320), "1 h 12 min")
        XCTAssertEqual(FolderTranscriptionModel.durationText(7_200), "2 h")
        XCTAssertEqual(FolderTranscriptionModel.summary(plan()), "3 recordings · 1 h 12 min")
        XCTAssertEqual(FolderTranscriptionModel.summary(plan(files: 1, exact: false)), "1 recording · about 1 h 12 min")
        XCTAssertEqual(FolderTranscriptionModel.summary(plan(files: 5_000, truncated: true)), "5,000+ recordings · 1 h 12 min")
    }

    func testConfirmationStatesCostAndThatTheFolderIsNotChanged() {
        let message = FolderTranscriptionModel.confirmMessage(plan())
        XCTAssertTrue(message.contains("about 4 min"))
        XCTAssertTrue(message.contains("your folder is not changed"))
        XCTAssertTrue(FolderTranscriptionModel.confirmMessage(plan(estimate: 20)).contains("less than a minute"))
    }

    func testShowsOnlyWithRecordingsOrWhenOn() {
        XCTAssertFalse(FolderTranscriptionModel.shows(nil))
        XCTAssertFalse(FolderTranscriptionModel.shows(plan(files: 0)))
        XCTAssertTrue(FolderTranscriptionModel.shows(plan(files: 0, enabled: true)))
        XCTAssertTrue(FolderTranscriptionModel.stateLine(plan(available: false)).contains("no speech engine"))
    }

    func testTurningOnCallsTheRuntimeAndReloadsThePlan() async {
        let api = FakeTranscriptionAPI(plan: plan())
        let model = FolderTranscriptionModel()
        model.load(api)
        await waitUntil { model.plan != nil }
        model.setEnabled(true, api)
        await waitUntil { model.plan?.enabled == true && !model.busy }
        XCTAssertEqual(api.calls, [true])
        XCTAssertNil(model.failure)
    }

    func testASecondSwitchDoesNotDropTheFirstAndBusyEndsWithTheLast() async {
        let api = FakeTranscriptionAPI(plan: plan())
        let model = FolderTranscriptionModel()
        model.setEnabled(true, api)
        model.setEnabled(false, api)
        XCTAssertTrue(model.busy)
        await waitUntil { api.calls.count == 2 && !model.busy }
        XCTAssertEqual(api.calls, [true, false])
        XCTAssertEqual(model.plan?.enabled, false)
    }

}

@MainActor
private final class FakeTranscriptionAPI: FolderTranscriptionManaging {
    var current: FolderTranscriptionPlan
    var calls: [Bool] = []
    init(plan: FolderTranscriptionPlan) { current = plan }

    func folderTranscriptionPlan() async throws -> FolderTranscriptionPlan? { current }

    func setFolderTranscription(_ enabled: Bool) async throws {
        calls.append(enabled)
        current = FolderTranscriptionPlan(
            folder: current.folder, enabled: enabled, available: current.available, engine: current.engine, reason: current.reason,
            files: current.files, sizeBytes: current.sizeBytes, durationSeconds: current.durationSeconds, durationExact: current.durationExact,
            estimatedSeconds: current.estimatedSeconds, examples: current.examples, truncated: current.truncated
        )
    }
}
