import XCTest
@testable import Mokun

/// Folder index chip + popover copy (Chat-Cowork-Folder-Parity Phase 10):
/// decode the runtime's wire scalar, never re-derive state.
final class FolderIndexPresentationTests: XCTestCase {
    private func progress(_ json: String) throws -> FolderIndexProgress {
        try JSONDecoder().decode(FolderIndexProgress.self, from: Data(json.utf8))
    }

    private let indexing = """
    {"stage":"extracting","stages":{"scanning":{"done":1200,"total":1200},"extracting":{"done":300,"total":1200},
     "ocr":{"done":180,"total":180},"embedding":{"done":290,"total":1200}},
     "currentFile":"Rechnungen/2025-03.pdf","searchableFiles":290,"totalFiles":1200,"etaSeconds":1265,
     "reason":{"kind":"ocr","files":37,"pages":180,"secPerPage":0.4},"errors":{"count":1,"first":["archiv/alt.xls: legacy format"]},
     "durationsMs":{"scanning":2100,"extracting":61000,"ocr":72000,"embedding":30500},"startedAt":1,"updatedAt":2}
    """

    func testIndexingShowsPercentEtaStagesAndWhy() throws {
        let p = FolderIndexPresentation(progress: try progress(indexing), folderPath: "/Users/me/Projekt")
        XCTAssertEqual(p.badge, .percent(25))
        XCTAssertEqual(p.title, "Preparing Projekt")
        XCTAssertEqual(p.subtitle, "290 of 1,200 files are already searchable.")
        XCTAssertEqual(p.etaText, "about 21 min left")
        XCTAssertEqual(p.stages.map(\.title), ["Finding files", "Reading contents", "Reading scans", "Understanding contents"])
        // Understanding runs alongside reading once it has made progress.
        XCTAssertEqual(p.stages.map(\.state), [.done, .active, .done, .active])
        XCTAssertEqual(p.stages[1].durationText, "1 min 1 s")
        XCTAssertTrue(p.whyText?.hasPrefix("37 PDFs are scanned images (180 pages so far)") == true)
        XCTAssertTrue(p.whyText?.contains("Nothing leaves your Mac") == true)
        XCTAssertEqual(p.errors, [FolderIndexPresentation.ErrorRow(file: "archiv/alt.xls", message: "legacy format")])
        XCTAssertTrue(p.canPause)
        XCTAssertEqual(p.currentFile, "Rechnungen/2025-03.pdf")
    }

    func testReadyPausedAndUnmeasuredEta() throws {
        let ready = FolderIndexPresentation(
            progress: try progress(indexing.replacingOccurrences(of: "\"stage\":\"extracting\"", with: "\"stage\":\"ready\"")
                .replacingOccurrences(of: "\"count\":1,\"first\":[\"archiv/alt.xls: legacy format\"]", with: "\"count\":0,\"first\":[]")),
            folderPath: "/x/Projekt"
        )
        XCTAssertEqual(ready.badge, .ready)
        XCTAssertNil(ready.etaText)
        XCTAssertEqual(ready.stages.map(\.state), [.done, .done, .done, .done])

        let paused = FolderIndexPresentation(
            progress: try progress(indexing.replacingOccurrences(of: "\"stage\":\"extracting\"", with: "\"stage\":\"paused\"")),
            folderPath: "/x/Projekt"
        )
        XCTAssertEqual(paused.badge, .paused)
        XCTAssertTrue(paused.isPaused)
        XCTAssertNil(paused.etaText)

        // An older runtime without durations, and no measured ETA yet.
        let early = FolderIndexPresentation(
            progress: try progress(indexing.replacingOccurrences(of: "\"etaSeconds\":1265", with: "\"etaSeconds\":null")
                .replacingOccurrences(of: "\"durationsMs\":{\"scanning\":2100,\"extracting\":61000,\"ocr\":72000,\"embedding\":30500},", with: "")),
            folderPath: "/x/Projekt"
        )
        XCTAssertNil(early.etaText)
        XCTAssertNil(early.stages[1].durationText)
    }

    func testPartlyReadFilesAndSeparateModelStart() throws {
        let json = indexing
            .replacingOccurrences(of: "\"embedding\":30500}", with: "\"embedding\":30500,\"modelLoad\":12000}")
            .replacingOccurrences(of: "\"startedAt\":1", with: "\"partial\":{\"count\":1,\"first\":[\"Deck.pptx: 1 embedded object or macro part was not opened (oleObject1.bin); the document's own text was read.\"]},\"startedAt\":1")
        let p = FolderIndexPresentation(progress: try progress(json), folderPath: "/x/Projekt")
        XCTAssertEqual(p.partialCount, 1)
        XCTAssertEqual(p.partials.first?.file, "Deck.pptx")
        XCTAssertEqual(p.stages.last?.durationText, "31 s + 12 s start")
        // An older runtime without the fields still decodes.
        XCTAssertTrue(FolderIndexPresentation(progress: try progress(indexing), folderPath: "/x").partials.isEmpty)
    }

    func testEtaRounding() {
        XCTAssertEqual(FolderIndexPresentation.eta(7), "about 10 s left")
        XCTAssertEqual(FolderIndexPresentation.eta(44), "about 40 s left")
        XCTAssertEqual(FolderIndexPresentation.eta(95), "about 2 min left")
        XCTAssertEqual(FolderIndexPresentation.eta(3 * 3600 + 7 * 60), "about 3 h 10 min left")
        XCTAssertEqual(FolderIndexPresentation.eta(2 * 3600 + 58 * 60), "about 3 h left")
        XCTAssertNil(FolderIndexPresentation.eta(0))
    }

    // MARK: - Skipped files and chip labels

    func testSkippedFilesBecomeNoticesAndOlderRuntimesStaySilent() throws {
        let json = indexing.replacingOccurrences(
            of: "\"startedAt\":1",
            with: "\"skipped\":{\"cloudOnlyFiles\":37,\"cloudOnlyBytes\":4200000000,\"limitReached\":true,\"maxFiles\":5000},\"startedAt\":1"
        )
        let p = FolderIndexPresentation(progress: try progress(json), folderPath: "/x/Projekt")
        XCTAssertEqual(p.skippedNotices.map(\.id), ["cloud", "cap"])
        XCTAssertEqual(p.skippedNotices[0].text, "37 files exist only in the cloud and are not downloaded.")
        XCTAssertEqual(p.skippedNotices[1].text, "Mokun indexes at most 5,000 files per folder. The rest stays unsearchable.")

        XCTAssertTrue(FolderIndexPresentation(progress: try progress(indexing), folderPath: "/x").skippedNotices.isEmpty)

        // A half-filled scalar still decodes; the cap reads without a number.
        let sparse = indexing.replacingOccurrences(of: "\"startedAt\":1", with: "\"skipped\":{\"limitReached\":true},\"startedAt\":1")
        let capOnly = FolderIndexPresentation(progress: try progress(sparse), folderPath: "/x")
        XCTAssertEqual(capOnly.skippedNotices.map(\.id), ["cap"])
        XCTAssertEqual(capOnly.skippedNotices.first?.text, "This folder has more files than Mokun indexes. The rest stays unsearchable.")
    }

    func testChipLabelNamesReadyAndPausedOnly() throws {
        func chip(stage: String, errors: Bool = false) throws -> String? {
            var json = indexing.replacingOccurrences(of: "\"stage\":\"extracting\"", with: "\"stage\":\"\(stage)\"")
            if !errors {
                json = json.replacingOccurrences(of: "\"count\":1,\"first\":[\"archiv/alt.xls: legacy format\"]", with: "\"count\":0,\"first\":[]")
            }
            return FolderIndexPresentation(progress: try progress(json), folderPath: "/x/Projekt").chipLabel
        }
        XCTAssertEqual(try chip(stage: "ready"), "Index ready")
        XCTAssertEqual(try chip(stage: "paused"), "Paused")
        XCTAssertNil(try chip(stage: "extracting"))
        XCTAssertNil(try chip(stage: "ready", errors: true))
    }

    // MARK: - The plan dialog

    private func plan(_ json: String) throws -> FolderIndexPlan {
        try JSONDecoder().decode(FolderIndexPlan.self, from: Data(json.utf8))
    }

    func testPlanStatesFilesSizeTimeAndIndexSize() throws {
        let decoded = try plan("""
        {"path":"/Users/me/Kunden","files":1200,"sizeBytes":4200000000,"truncated":false,"maxFiles":5000,
         "cloudOnlyFiles":0,"cloudOnlyBytes":0,"cloudFolder":false,"estimatedSeconds":780,
         "estimatedIndexBytes":180000000,"alreadyIndexedFiles":0}
        """)
        let p = FolderIndexPlanPresentation(folderName: "Kunden", plan: decoded)
        XCTAssertEqual(p.title, "Add and index “Kunden”?")
        XCTAssertEqual(p.confirmTitle, "Add and index")
        XCTAssertEqual(p.summary, "1,200 files · \(FolderIndexPlanPresentation.sizeText(4_200_000_000))")
        XCTAssertEqual(p.facts, [
            "First pass takes about 13 min in the background.",
            "The index needs roughly \(FolderIndexPlanPresentation.sizeText(180_000_000)) on this Mac."
        ])
        XCTAssertTrue(p.notices.isEmpty)
        XCTAssertFalse(p.isLoading)
    }

    func testPlanWarnsAboutCloudOnlyFilesTheCapAndExistingRows() throws {
        let decoded = try plan("""
        {"path":"/Users/me/OneDrive/Archiv","files":5000,"sizeBytes":9000,"truncated":true,"maxFiles":5000,
         "cloudOnlyFiles":12,"cloudOnlyBytes":4200000000,"cloudFolder":true,"estimatedSeconds":null,
         "estimatedIndexBytes":0,"alreadyIndexedFiles":7}
        """)
        let p = FolderIndexPlanPresentation(folderName: "Archiv", plan: decoded)
        XCTAssertEqual(p.facts, ["7 files of this folder are already indexed."])
        XCTAssertEqual(p.notices.map(\.id), ["cloud", "cap"])
        XCTAssertEqual(p.notices[0].text, "12 files exist only in the cloud and are not downloaded.")
        XCTAssertEqual(p.notices[1].text, "Mokun indexes at most 5,000 files per folder. The rest stays unsearchable.")

        // A cloud-sync folder without placeholders still gets the hint.
        let synced = try plan("""
        {"path":"/Users/me/Dropbox","files":3,"sizeBytes":9000,"cloudFolder":true}
        """)
        let hint = FolderIndexPlanPresentation(folderName: "Dropbox", plan: synced)
        XCTAssertEqual(hint.notices.map(\.id), ["cloud"])
        XCTAssertEqual(hint.notices.first?.text, "This folder is synced from the cloud. Files that exist only online are skipped, never downloaded.")
    }

    func testWithoutAPlanTheDialogIsAPlainConfirmation() throws {
        let loading = FolderIndexPlanPresentation(folderName: "Kunden", plan: nil, isLoading: true)
        XCTAssertTrue(loading.isLoading)
        XCTAssertEqual(loading.summary, "Checking the folder…")

        let failed = FolderIndexPlanPresentation(folderName: "Kunden", plan: nil)
        XCTAssertFalse(failed.isLoading)
        XCTAssertTrue(failed.summary.hasPrefix("Mokun reads the files in this folder"))
        XCTAssertTrue(failed.facts.isEmpty)
        XCTAssertTrue(failed.notices.isEmpty)
        XCTAssertEqual(failed.confirmTitle, "Add and index")

        let empty = FolderIndexPlanPresentation(folderName: "Leer", plan: try plan("{\"path\":\"/x/Leer\"}"))
        XCTAssertTrue(empty.summary.hasPrefix("No files to index in this folder right now."))
        XCTAssertTrue(empty.facts.isEmpty)
    }

    func testPlanDurationRoundsAndSkipsWhatCannotBeEstimated() {
        XCTAssertNil(FolderIndexPlanPresentation.durationText(nil))
        XCTAssertNil(FolderIndexPlanPresentation.durationText(-1))
        XCTAssertEqual(FolderIndexPlanPresentation.durationText(20), "First pass takes less than a minute in the background.")
        XCTAssertEqual(FolderIndexPlanPresentation.durationText(5_400), "First pass takes about 1 h 30 min in the background.")
    }
}

@MainActor
final class FolderIndexConfirmationModelTests: XCTestCase {
    func testPlanFillsTheOpenDialogAndApprovalResumesTheCaller() async {
        let model = FolderIndexConfirmationModel()
        let planner = StubPlanner(plan: FolderIndexPlan(path: "/x/Kunden", files: 12))
        let decision = Task { await model.confirm(path: "/x/Kunden", planner: planner) }
        await waitUntil { model.request?.plan != nil }
        XCTAssertTrue(model.isPresented)
        XCTAssertEqual(model.presentation?.isLoading, false)
        XCTAssertEqual(model.presentation?.title, "Add and index “Kunden”?")
        model.resolve(true)
        let approved = await decision.value
        XCTAssertTrue(approved)
        XCTAssertFalse(model.isPresented)
        XCTAssertNil(model.request)
    }

    func testAFailedPlanStillLetsTheFolderBeAdded() async {
        let model = FolderIndexConfirmationModel()
        let decision = Task { await model.confirm(path: "/x/Kunden", planner: StubPlanner(plan: nil)) }
        await waitUntil { model.request?.isLoading == false }
        XCTAssertNil(model.request?.plan)
        XCTAssertTrue(model.presentation?.summary.hasPrefix("Mokun reads the files") == true)
        model.resolve(true)
        let approved = await decision.value
        XCTAssertTrue(approved)
    }

    func testConfirmingNeverWaitsForASlowPlan() async {
        let model = FolderIndexConfirmationModel()
        let planner = StubPlanner(plan: FolderIndexPlan(path: "/x/Kunden", files: 1), delayNanoseconds: 60_000_000_000)
        let decision = Task { await model.confirm(path: "/x/Kunden", planner: planner) }
        await waitUntil { model.request != nil }
        XCTAssertEqual(model.request?.isLoading, true)
        model.resolve(true)
        let approved = await decision.value
        XCTAssertTrue(approved)
    }

    func testClosingTheSheetWithoutAButtonDeclines() async {
        let model = FolderIndexConfirmationModel()
        let decision = Task { await model.confirm(path: "/x/Kunden", planner: StubPlanner(plan: nil)) }
        await waitUntil { model.isPresented }
        model.sheetPresentationChanged(false)
        let approved = await decision.value
        XCTAssertFalse(approved)
        XCTAssertNil(model.request)
    }

    /// A button closes the sheet first and runs right after: the action wins over the close.
    func testAButtonActionAfterTheSheetClosedStillApproves() async {
        let model = FolderIndexConfirmationModel()
        let decision = Task { await model.confirm(path: "/x/Kunden", planner: StubPlanner(plan: nil)) }
        await waitUntil { model.isPresented }
        model.sheetPresentationChanged(false)
        model.resolve(true)
        let approved = await decision.value
        XCTAssertTrue(approved)
    }

    func testANewRequestDeclinesTheOneStillOpen() async {
        let model = FolderIndexConfirmationModel()
        let first = Task { await model.confirm(path: "/x/Eins", planner: StubPlanner(plan: nil)) }
        await waitUntil { model.request?.folderPath == "/x/Eins" }
        let second = Task { await model.confirm(path: "/x/Zwei", planner: StubPlanner(plan: nil)) }
        let firstApproved = await first.value
        XCTAssertFalse(firstApproved)
        await waitUntil { model.request?.folderPath == "/x/Zwei" }
        model.resolve(true)
        let secondApproved = await second.value
        XCTAssertTrue(secondApproved)
    }
}

@MainActor
private final class StubPlanner: FolderIndexPlanning {
    let plan: FolderIndexPlan?
    let delayNanoseconds: UInt64

    init(plan: FolderIndexPlan?, delayNanoseconds: UInt64 = 0) {
        self.plan = plan
        self.delayNanoseconds = delayNanoseconds
    }

    func folderIndexPlan(path: String) async -> FolderIndexPlan? {
        if delayNanoseconds > 0 { try? await Task.sleep(nanoseconds: delayNanoseconds) }
        return plan
    }
}
