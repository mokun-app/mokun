import XCTest
@testable import Mokun

/// The design-system import dialog's logic: the phase words and the bar's
/// position (pure), and the store's run from the pick to its end. The runtime
/// half is `design-system-import-progress.test.ts`.
@MainActor
final class DesignImportTests: XCTestCase {
    private func progress(
        _ phase: String, _ step: Int, of steps: Int, fraction: Double? = nil, title: String? = nil
    ) -> DesignImportProgress {
        DesignImportProgress(phase: phase, step: step, steps: steps, fraction: fraction, title: title)
    }

    private func run(_ progress: DesignImportProgress? = nil, _ outcome: DesignImportRun.Outcome = .running) -> DesignImportRun {
        DesignImportRun(sourceName: "Acme", progress: progress, outcome: outcome)
    }

    // MARK: Wire

    func testPhasesAreExactlyTheRuntimesClosedSet() throws {
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { root.deleteLastPathComponent() }  // file → MokunTests → swift-gui → packages → repo root
        root.appendPathComponent("contracts/design-import-phases.json")
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: root)) as? [String: Any]
        let contract = try XCTUnwrap(json?["phases"] as? [String])
        XCTAssertEqual(DesignImportPhase.allCases.map(\.rawValue), contract)
        XCTAssertEqual(Set(DesignImportPhase.allCases.map(\.text)).count, contract.count, "every phase has its own words")
        XCTAssertTrue(DesignImportPhase.allCases.allSatisfy { !$0.text.isEmpty })
    }

    func testProgressDecodesFromTheSnapshotAndToleratesWhatItDoesNotKnow() throws {
        let decoded = try IpcJSON.decode(
            ["phase": "rendering_layouts", "step": 2, "steps": 5, "title": "Northwind"] as [String: Any]
        ) as DesignImportProgress
        XCTAssertEqual(decoded, progress("rendering_layouts", 2, of: 5, title: "Northwind"))
        XCTAssertEqual(DesignImportPhase(rawValue: decoded.phase), .renderingLayouts)
        XCTAssertNil(DesignImportPhase(rawValue: "a_phase_from_a_newer_runtime"))
    }

    // MARK: Words

    func testStatusNamesThePhaseAndFallsBackToAGenericLine() {
        XCTAssertEqual(run().status, "Importing…", "before the runtime says anything")
        XCTAssertEqual(run(progress("unpacking", 1, of: 4)).status, DesignImportPhase.unpacking.text)
        XCTAssertEqual(run(progress("a_phase_from_a_newer_runtime", 1, of: 4)).status, "Importing…")
        XCTAssertEqual(run(progress("saving", 3, of: 4), .finished(systemId: "acme")).status, "Ready to use")
        XCTAssertEqual(run(nil, .failed("No design system found")).status, "No design system found")
    }

    func testTitleNamesThePickedSourceUntilTheRuntimeKnowsTheSystem() {
        XCTAssertEqual(run().title, "Importing “Acme”")
        XCTAssertEqual(run(progress("saving", 3, of: 4, title: "Acme Brand")).title, "Importing “Acme Brand”")
        XCTAssertEqual(run(nil, .finished(systemId: "acme")).title, "Imported “Acme”")
        XCTAssertEqual(run(nil, .failed("x")).title, "Import failed")
    }

    // MARK: Position

    func testBarFillsWithTheStepsFinishedPlusTheMeasuredShareOfTheRunningOne() {
        XCTAssertNil(run().fraction, "nothing to measure before the first record")
        XCTAssertEqual(run(progress("reading", 1, of: 4)).fraction, 0)
        XCTAssertEqual(run(progress("saving", 3, of: 4)).fraction, 0.5)
        XCTAssertEqual(run(progress("unpacking", 2, of: 4, fraction: 0.5)).fraction, 0.375)
        XCTAssertEqual(run(progress("saving", 3, of: 4, fraction: 7)).fraction, 0.75, "a share past 1 counts as the whole step")
        XCTAssertEqual(run(progress("preview", 9, of: 4)).fraction, 1, "a step past the plan never overfills")
        XCTAssertEqual(run(progress("reading", 1, of: 0)).fraction, 0)
        XCTAssertEqual(run(progress("saving", 3, of: 4), .finished(systemId: "acme")).fraction, 1)
        XCTAssertEqual(run(progress("saving", 3, of: 4), .failed("x")).fraction, 0.5, "a failure stops where it stood")
    }

    func testStepCountsShowOnlyWhileRunningWithAKnownPlan() {
        XCTAssertNil(run().stepCounts)
        XCTAssertEqual(run(progress("saving", 3, of: 4)).stepCounts?.step, 3)
        XCTAssertEqual(run(progress("saving", 3, of: 4)).stepCounts?.steps, 4)
        XCTAssertEqual(run(progress("saving", 7, of: 4)).stepCounts?.step, 4, "clamped into the plan")
        XCTAssertNil(run(progress("saving", 3, of: 0)).stepCounts)
        XCTAssertNil(run(progress("saving", 3, of: 4), .finished(systemId: "acme")).stepCounts)
    }

    // MARK: Source name

    func testSourceNameDropsTheExtensionOfAFileButNotOfAFolder() {
        XCTAssertEqual(DesignTabStore.importSourceName(URL(fileURLWithPath: "/Users/me/Downloads/Acme Brand.zip")), "Acme Brand")
        XCTAssertEqual(DesignTabStore.importSourceName(URL(fileURLWithPath: "/Users/me/Brand v2.0", isDirectory: true)), "Brand v2.0")
    }

    // MARK: The store's run

    private func makeStore() -> (DesignTabStore, DesignClientFake) {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.importFinishedHold = .zero
        return (store, client)
    }

    private let source = URL(fileURLWithPath: "/Users/me/Downloads/Acme.zip")

    func testRunFollowsTheRuntimeToFinishedAndLeavesByItself() async {
        let (store, client) = makeStore()
        var seen: [DesignImportRun] = []
        client.duringImport = { [unowned store] in
            store.noteImportProgress(DesignImportProgress(phase: "unpacking", step: 1, steps: 4))
            store.noteImportProgress(DesignImportProgress(phase: "saving", step: 3, steps: 4, title: "Acme Brand"))
            if let run = store.importRun { seen.append(run) }
            XCTAssertTrue(store.isImporting)
        }

        let id = await store.importDesignSystem(from: source)

        XCTAssertEqual(id, "acme")
        XCTAssertEqual(seen.first?.progress?.phase, "saving")
        XCTAssertEqual(seen.first?.title, "Importing “Acme Brand”")
        XCTAssertEqual(store.importRun?.outcome, .finished(systemId: "acme"))
        XCTAssertFalse(store.isImporting)
        XCTAssertEqual(store.pack.designSystems.map(\.id), ["acme"], "the catalog is reloaded before the run reads as done")
        for _ in 0..<100 where store.importRun != nil { await Task.yield() }
        XCTAssertNil(store.importRun, "a finished run leaves after its hold")
    }

    func testNotesFromTheRuntimeHoldTheFinishedRunOpenUntilClosed() async {
        let (store, client) = makeStore()
        client.importWarnings = [
            DesignImportWarning(code: "vector_pictures", text: "EMF/WMF vector pictures are kept as assets."),
            DesignImportWarning(code: "components_capped", text: "Only the first 40 of 55 shown slides became components.")
        ]
        store.importFinishedHold = .milliseconds(1)

        let id = await store.importDesignSystem(from: source)

        XCTAssertEqual(id, "acme")
        XCTAssertEqual(store.importRun?.warnings.map(\.code), ["vector_pictures", "components_capped"])
        XCTAssertEqual(store.importRun?.hasNotes, true)
        try? await Task.sleep(for: .milliseconds(50))
        XCTAssertNotNil(store.importRun, "a run with notes does not leave by itself")

        store.dismissImport()
        XCTAssertNil(store.importRun)

        client.importWarnings = []
        _ = await store.importDesignSystem(from: source)
        XCTAssertEqual(store.importRun?.hasNotes, false)
        for _ in 0..<100 where store.importRun != nil { await Task.yield() }
        XCTAssertNil(store.importRun, "a clean import still leaves after its hold")
    }

    func testImportNotesAreReadFromTheResultList() {
        let raw: [[String: Any]] = [
            ["code": "vector_pictures", "args": ["count": 1], "text": "  Kept as assets.  "],
            ["code": "empty", "text": "   "],
            ["code": "no_text"],
            ["text": "No code"]
        ]
        XCTAssertEqual(
            DesignImportWarning.parse(raw),
            [
                DesignImportWarning(code: "vector_pictures", text: "Kept as assets."),
                DesignImportWarning(code: "", text: "No code")
            ]
        )
        XCTAssertEqual(DesignImportWarning.parse(nil), [])
        XCTAssertEqual(DesignImportWarning.parse("not a list"), [])
    }

    func testFailureStaysInTheDialogUntilClosedAndKeepsTheReasonOnTheOverview() async {
        let (store, client) = makeStore()
        client.importFailure = "No design system found"

        let failed = await store.importDesignSystem(from: source)

        XCTAssertNil(failed)
        XCTAssertEqual(store.importRun?.outcome, .failed("No design system found"))
        XCTAssertEqual(store.importError?.hasPrefix("“Acme.zip” was not imported:"), true)
        XCTAssertFalse(store.isImporting, "a failed run does not block the next pick")
        await Task.yield()
        XCTAssertNotNil(store.importRun, "nothing but Close removes a failure")

        store.dismissImport()
        XCTAssertNil(store.importRun)

        client.importFailure = nil
        let retried = await store.importDesignSystem(from: source)
        XCTAssertEqual(retried, "acme")
        XCTAssertEqual(store.importRun?.outcome, .finished(systemId: "acme"), "the new run replaced the old")
    }

    func testRecordsOutsideARunChangeNothing() async {
        let (store, _) = makeStore()
        store.noteImportProgress(DesignImportProgress(phase: "saving", step: 3, steps: 4))
        XCTAssertNil(store.importRun, "another client's import starts no run here")

        _ = await store.importDesignSystem(from: source)
        store.noteImportProgress(DesignImportProgress(phase: "preview", step: 4, steps: 4))
        XCTAssertNil(store.importRun?.progress, "a record after the end does not reopen the run")
        store.noteImportProgress(nil)
    }

    func testASecondPickWaitsForTheRunningImport() async {
        let (store, client) = makeStore()
        store.importFinishedHold = .seconds(60)
        let gate = ImportGate()
        client.duringImport = { await gate.wait() }

        let first = Task { await store.importDesignSystem(from: source) }
        for _ in 0..<100 where !store.isImporting { await Task.yield() }
        XCTAssertTrue(store.isImporting)

        let second = await store.importDesignSystem(from: URL(fileURLWithPath: "/Users/me/Other.zip"))
        XCTAssertNil(second)
        XCTAssertEqual(client.imported, [source.path], "the runtime was asked once")

        store.dismissEndedImport()
        XCTAssertTrue(store.isImporting, "a dialog hidden by something else does not end a running import")

        await gate.open()
        _ = await first.value
        XCTAssertEqual(store.importRun?.outcome, .finished(systemId: "acme"))
        store.dismissImport()
    }

    func testAnEndedRunIsClearedWhenItsDialogIsHiddenElsewhere() async {
        let (store, client) = makeStore()
        store.importFinishedHold = .seconds(60)
        _ = await store.importDesignSystem(from: source)
        XCTAssertNotNil(store.importRun)
        store.dismissEndedImport()
        XCTAssertNil(store.importRun)

        client.importFailure = "x"
        _ = await store.importDesignSystem(from: source)
        store.dismissEndedImport()
        XCTAssertNil(store.importRun)
    }
}

/// Holds a fake runtime call until the test lets it go.
@MainActor
private final class ImportGate {
    private var continuation: CheckedContinuation<Void, Never>?

    func wait() async {
        await withCheckedContinuation { continuation = $0 }
    }

    func open() async {
        continuation?.resume()
        continuation = nil
    }
}
