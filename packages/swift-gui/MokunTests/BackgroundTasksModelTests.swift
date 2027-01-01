import XCTest
@testable import Mokun

@MainActor
private final class FakeTaskShell: InspectorShellTaskRunning {
    var items: [InspectorShellTaskItem] = []
    var kills: [String] = []
    var listThrows = false
    var killSucceeds = true
    var output = ""

    struct Unavailable: Error {}

    func startInspectorShellTask(cols: Int, rows: Int) async throws -> InspectorShellTaskStart {
        InspectorShellTaskStart(success: true, taskId: "t1", error: nil)
    }

    func readInspectorShellTask(_ taskId: String, offset: Int, waitMs: Int) async throws -> InspectorShellTaskRead {
        InspectorShellTaskRead(success: true, status: "running", output: output, exitCode: nil, signal: nil, error: nil)
    }

    func resizeInspectorShellTask(_ taskId: String, cols: Int, rows: Int) async throws -> Bool { true }

    func writeInspectorShellTask(_ taskId: String, input: String) async throws -> Bool { true }

    func killInspectorShellTask(_ taskId: String) async throws -> Bool {
        kills.append(taskId)
        if !killSucceeds { return false }
        // The manager keeps a killed task as settled within its retention
        // window; the next list reflects the new status.
        if let index = items.firstIndex(where: { $0.taskId == taskId }) {
            let old = items[index]
            items[index] = InspectorShellTaskItem(
                taskId: old.taskId,
                command: old.command,
                status: "killed",
                origin: old.origin,
                startedAtMs: old.startedAtMs,
                endedAtMs: Date().timeIntervalSince1970 * 1000,
                pid: old.pid,
                exitCode: nil,
                signal: nil,
                pty: old.pty
            )
        }
        return true
    }

    func listInspectorShellTasks() async throws -> [InspectorShellTaskItem] {
        if listThrows { throw Unavailable() }
        return items
    }
}

@MainActor
final class BackgroundTasksModelTests: XCTestCase {
    private func item(
        id: String,
        origin: String,
        status: String = "running",
        startedAtMs: Double = 1_000,
        endedAtMs: Double? = nil
    ) -> InspectorShellTaskItem {
        InspectorShellTaskItem(
            taskId: id,
            command: "npm run dev",
            status: status,
            origin: origin,
            startedAtMs: startedAtMs,
            endedAtMs: endedAtMs,
            pid: 4242,
            exitCode: status == "running" ? nil : 0,
            signal: nil,
            pty: false
        )
    }

    func testAStopSaysWhetherTheUserPressedIt() {
        var task = item(id: "t1", origin: "start", status: "killed")
        let plain = task.statusLabel
        task.stoppedByUser = true
        XCTAssertNotEqual(task.statusLabel, plain)
    }

    func testRefreshTracksModelTasksAndHidesTheTerminalLane() async {
        let shell = FakeTaskShell()
        shell.items = [
            item(id: "m1", origin: "start"),
            item(id: "e1", origin: "exec"),
            item(id: "i1", origin: "inspector")
        ]
        let model = BackgroundTasksModel(shell: shell)

        await model.refresh()

        XCTAssertEqual(model.tasks.map(\.taskId), ["m1", "e1"])
        XCTAssertEqual(model.runningCount, 2)
        XCTAssertNil(model.lastError)
    }

    func testAnOpenTaskShowsItsOutputAndKeepsReading() async {
        let shell = FakeTaskShell()
        shell.items = [item(id: "m1", origin: "start")]
        shell.output = "ready\n"
        let model = BackgroundTasksModel(shell: shell)
        await model.refresh()
        XCTAssertNil(model.openOutput)

        await model.toggleOutput(model.tasks[0])
        XCTAssertEqual(model.openOutput, "ready")
        shell.output = "ready\nGET /\n"
        await model.refresh()
        XCTAssertEqual(model.openOutput, "ready\nGET /")

        await model.toggleOutput(model.tasks[0])
        XCTAssertNil(model.openTaskId)
        XCTAssertNil(model.openOutput)
    }

    func testRunningTasksComeFirstAndFinishedOnesNewestFirst() async {
        let shell = FakeTaskShell()
        shell.items = [
            item(id: "old", origin: "exec", status: "exited", endedAtMs: 2_000),
            item(id: "live", origin: "start"),
            item(id: "new", origin: "exec", status: "exited", endedAtMs: 9_000)
        ]
        let model = BackgroundTasksModel(shell: shell)

        await model.refresh()

        XCTAssertEqual(model.runningTasks.map(\.taskId), ["live"])
        XCTAssertEqual(model.finishedTasks.map(\.taskId), ["new", "old"])
    }

    func testKillStopsATaskAndRefreshes() async {
        let shell = FakeTaskShell()
        shell.items = [item(id: "m1", origin: "start")]
        let model = BackgroundTasksModel(shell: shell)
        await model.refresh()
        XCTAssertEqual(model.runningCount, 1)

        await model.kill(model.tasks[0])

        XCTAssertEqual(shell.kills, ["m1"])
        XCTAssertEqual(model.tasks.count, 1)
        XCTAssertEqual(model.tasks[0].status, "killed")
        XCTAssertEqual(model.runningCount, 0)
    }

    func testRefreshSurfacesAFailure() async {
        let shell = FakeTaskShell()
        shell.listThrows = true
        let model = BackgroundTasksModel(shell: shell)

        await model.refresh()

        XCTAssertTrue(model.tasks.isEmpty)
        XCTAssertNotNil(model.lastError)
    }

    func testRefusedKillSurfacesAnErrorThatSurvivesTheRefresh() async {
        let shell = FakeTaskShell()
        shell.items = [item(id: "m1", origin: "start")]
        shell.killSucceeds = false
        let model = BackgroundTasksModel(shell: shell)
        await model.refresh()

        await model.kill(model.tasks[0])

        XCTAssertNotNil(model.lastError)
        XCTAssertEqual(model.tasks.map(\.taskId), ["m1"])
    }

    func testFailedPollKeepsTheLastListAndClearsOnRecovery() async {
        let shell = FakeTaskShell()
        shell.items = [item(id: "m1", origin: "start")]
        let model = BackgroundTasksModel(shell: shell)
        await model.refresh()

        shell.listThrows = true
        await model.refresh()
        XCTAssertEqual(model.tasks.map(\.taskId), ["m1"], "One bad poll must not blank the panel")
        XCTAssertNotNil(model.lastError)

        shell.listThrows = false
        await model.refresh()
        XCTAssertNil(model.lastError)
    }

    func testStatusLabelsAreLocalizedAndUnknownStatusShowsAsSent() {
        XCTAssertNotEqual(item(id: "a", origin: "start", status: "killed").statusLabel, "killed")
        XCTAssertNotEqual(item(id: "a", origin: "start", status: "running").statusLabel, "running")
        XCTAssertEqual(item(id: "a", origin: "start", status: "paused").statusLabel, "paused")
    }

    func testUptimeFormatsSecondsMinutesAndHours() {
        let model = BackgroundTasksModel(shell: FakeTaskShell())
        let seconds = model.uptime(for: item(id: "a", origin: "start", startedAtMs: 1_000, endedAtMs: 45_000))
        let minutes = model.uptime(for: item(id: "b", origin: "start", startedAtMs: 1_000, endedAtMs: 5 * 60_000 + 1_000))
        let hours = model.uptime(for: item(id: "c", origin: "start", startedAtMs: 1_000, endedAtMs: 72 * 60_000 + 1_000))
        XCTAssertEqual(seconds, "44s")
        XCTAssertEqual(minutes, "5m")
        XCTAssertEqual(hours, "1h 12m")
    }
}
