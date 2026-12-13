import XCTest
@testable import Mokun

/// Project group › Index: decode the runtime's `getProjectKnowledgeStatus` breakdown
/// and render it as-is — one row per folder, failures named per folder.
final class KnowledgeIndexPresentationTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_000_000)
    private var twoDaysAgoMs: Double { (now.timeIntervalSince1970 - 2 * 86_400) * 1000 }

    private func status(_ json: String) throws -> MokunAPIService.ProjectKnowledgeStatus {
        try JSONDecoder().decode(MokunAPIService.ProjectKnowledgeStatus.self, from: Data(json.utf8))
    }

    private func breakdown() throws -> MokunAPIService.ProjectKnowledgeStatus {
        try status("""
        {"available":true,"enabled":true,"fileCount":1393,"chunkCount":54633,"lastIndexedAt":\(twoDaysAgoMs),
         "lastError":"Document content does not match its .docx file type.",
         "sources":[
          {"path":"/Users/me/Kunden","label":"Kunden","kind":"read-only","fileCount":1392,"chunkCount":54630,
           "lastIndexedAt":\(twoDaysAgoMs),"errorCount":1,
           "errors":[{"path":"/Users/me/Kunden/2024/Angebot.docx","error":"Document content does not match its .docx file type."}]},
          {"path":"/Users/me/Notizen","label":"Notizen","kind":"document","fileCount":0,"chunkCount":0,
           "lastIndexedAt":null,"errorCount":0,"errors":[]}
         ],
         "other":{"fileCount":1,"chunkCount":3,"lastIndexedAt":\(twoDaysAgoMs),"errorCount":0,"errors":[]}}
        """)
    }

    func testRowsPerFolderNameTheFilesThatFailed() throws {
        let p = KnowledgeIndexPresentation(status: try breakdown(), progress: nil, now: now, home: "/Users/me")

        XCTAssertEqual(p.empty, .none)
        XCTAssertEqual(p.rows.map(\.title), ["Kunden", "Notizen", "Earlier folders"])

        let kunden = p.rows[0]
        XCTAssertEqual(kunden.kindText, "Folder")
        XCTAssertEqual(kunden.detail, "~/Kunden")
        XCTAssertEqual(kunden.countsText, "1,392 files · 54,630 passages")
        XCTAssertEqual(kunden.indexedText, "Indexed 2d ago")
        XCTAssertEqual(kunden.state, .issues(1))
        XCTAssertEqual(kunden.errors.map(\.file), ["2024/Angebot.docx"])
        XCTAssertEqual(kunden.errors.first?.path, "/Users/me/Kunden/2024/Angebot.docx")

        XCTAssertEqual(p.rows[1].kindText, "Project documents")
        XCTAssertEqual(p.rows[1].state, .notIndexedYet)
        XCTAssertEqual(p.rows[1].countsText, "Not indexed yet")

        // Rows no open folder owns stay listed: they are still searchable.
        XCTAssertNil(p.rows[2].folderPath)
        XCTAssertEqual(p.rows[2].countsText, "1 file · 3 passages")
    }

    func testTheKnowledgeTabsStatusLineIsOneReadOnlySentence() throws {
        func line(_ json: String) throws -> String {
            KnowledgeIndexPresentation.statusLine(try status(json), progress: nil)
        }
        func body(enabled: Bool, files: Int, paused: Bool = false) -> String {
            """
            {"available":true,"enabled":\(enabled),"fileCount":\(files),"chunkCount":0,"lastIndexedAt":null,"lastError":null,
             "sources":[],"other":null,"paused":\(paused)}
            """
        }
        XCTAssertEqual(try line(body(enabled: false, files: 0)), "Document search is off")
        XCTAssertEqual(try line(body(enabled: true, files: 0)), "Nothing indexed yet")
        XCTAssertEqual(try line(body(enabled: true, files: 1393)), "1,393 files searchable")
        XCTAssertEqual(try line(body(enabled: true, files: 12, paused: true)), "Indexing is paused · 12 files searchable")
    }

    func testSearchOffAndNothingIndexedAreDistinctEmptyStates() throws {
        let off = try status("""
        {"available":false,"enabled":false,"fileCount":0,"chunkCount":0,"lastIndexedAt":null,"lastError":null,"sources":[],"other":null}
        """)
        XCTAssertEqual(KnowledgeIndexPresentation(status: off, progress: nil, now: now).empty, .searchOff)

        let empty = try status("""
        {"available":true,"enabled":true,"fileCount":0,"chunkCount":0,"lastIndexedAt":null,"lastError":null,"sources":[],"other":null}
        """)
        XCTAssertEqual(KnowledgeIndexPresentation(status: empty, progress: nil, now: now).empty, .nothingIndexed)
    }

    /// Older runtimes send no breakdown — the pane shows the empty state, never a crash.
    func testOlderRuntimeWithoutBreakdownDecodes() throws {
        let legacy = try status("""
        {"available":true,"enabled":true,"fileCount":3,"chunkCount":9,"lastIndexedAt":null,"lastError":null}
        """)
        XCTAssertNil(legacy.sources)
        XCTAssertEqual(KnowledgeIndexPresentation(status: legacy, progress: nil, now: now).empty, .nothingIndexed)
    }

    func testRunningPassShowsOneActivityLine() throws {
        let progress = try JSONDecoder().decode(FolderIndexProgress.self, from: Data("""
        {"stage":"extracting","stages":{"scanning":{"done":1200,"total":1200},"extracting":{"done":300,"total":1200},
         "ocr":{"done":0,"total":0},"embedding":{"done":0,"total":0}},
         "currentFile":null,"searchableFiles":290,"totalFiles":1200,"etaSeconds":1265,
         "reason":null,"errors":{"count":0,"first":[]},"startedAt":1,"updatedAt":2}
        """.utf8))
        let p = KnowledgeIndexPresentation(status: try breakdown(), progress: progress, now: now)
        XCTAssertEqual(p.activity?.title, "Indexing…")
        XCTAssertEqual(p.activity?.subtitle, "290 of 1,200 files are already searchable.")
        XCTAssertEqual(p.activity?.etaText, "about 21 min left")
        XCTAssertEqual(p.activity?.isPaused, false)

        let ready = try JSONDecoder().decode(FolderIndexProgress.self, from: Data("""
        {"stage":"ready","stages":{"scanning":{"done":1,"total":1},"extracting":{"done":1,"total":1},
         "ocr":{"done":0,"total":0},"embedding":{"done":1,"total":1}},
         "currentFile":null,"searchableFiles":1,"totalFiles":1,"etaSeconds":null,
         "reason":null,"errors":{"count":0,"first":[]},"startedAt":1,"updatedAt":2}
        """.utf8))
        XCTAssertNil(KnowledgeIndexPresentation(status: try breakdown(), progress: ready, now: now).activity)
    }

    func testStorageShowsSizeAndEmbeddedPassages() throws {
        let known = try status("""
        {"available":true,"enabled":true,"fileCount":10,"chunkCount":54633,"lastIndexedAt":null,"lastError":null,
         "sources":[],"other":null,"storageBytes":1288490188,"embeddedChunkCount":12000,"embeddingsEnabled":true,"paused":false}
        """)
        let p = KnowledgeIndexPresentation(status: known, progress: nil, now: now)
        XCTAssertEqual(p.storage?.sizeText, FolderIndexPlanPresentation.sizeText(1_288_490_188))
        XCTAssertEqual(p.storage?.embeddedText, "12,000 of 54,633")
        XCTAssertEqual(p.storage?.canRebuild, true)
        XCTAssertNil(p.activity)

        // Source code gets no vector, so the total is what can be embedded.
        let mixed = try status("""
        {"available":true,"enabled":true,"fileCount":10,"chunkCount":54633,"lastIndexedAt":null,"lastError":null,
         "storageBytes":4096,"embeddedChunkCount":12000,"embeddableChunkCount":12000,"embeddingsEnabled":true}
        """)
        XCTAssertEqual(KnowledgeIndexPresentation(status: mixed, progress: nil, now: now).storage?.embeddedText, "12,000 of 12,000")

        let off = try status("""
        {"available":true,"enabled":true,"fileCount":10,"chunkCount":5,"lastIndexedAt":null,"lastError":null,
         "storageBytes":4096,"embeddedChunkCount":0,"embeddingsEnabled":false}
        """)
        XCTAssertEqual(KnowledgeIndexPresentation(status: off, progress: nil, now: now).storage?.embeddedText, "Off")

        // An older runtime reports neither; the storage block stays away.
        let legacy = try status("""
        {"available":true,"enabled":true,"fileCount":3,"chunkCount":9,"lastIndexedAt":null,"lastError":null}
        """)
        XCTAssertNil(KnowledgeIndexPresentation(status: legacy, progress: nil, now: now).storage)
        XCTAssertNil(legacy.paused)
    }

    func testPersistedPauseOffersResumeEvenWithoutARunningPass() throws {
        let emptied = try status("""
        {"available":true,"enabled":true,"fileCount":0,"chunkCount":0,"lastIndexedAt":null,"lastError":null,
         "sources":[],"other":null,"storageBytes":4096,"paused":true}
        """)
        let activity = KnowledgeIndexPresentation(status: emptied, progress: nil, now: now).activity
        XCTAssertEqual(activity?.isPaused, true)
        XCTAssertEqual(activity?.title, "Indexing is paused")
        XCTAssertEqual(activity?.subtitle, "The index is empty. Resume to index your folders again.")

        let kept = try status("""
        {"available":true,"enabled":true,"fileCount":5,"chunkCount":50,"lastIndexedAt":null,"lastError":null,"paused":true}
        """)
        XCTAssertEqual(
            KnowledgeIndexPresentation(status: kept, progress: nil, now: now).activity?.subtitle,
            "New and changed files wait until you resume."
        )

        let off = try status("""
        {"available":false,"enabled":false,"fileCount":0,"chunkCount":0,"lastIndexedAt":null,"lastError":null,"paused":true}
        """)
        XCTAssertNil(KnowledgeIndexPresentation(status: off, progress: nil, now: now).activity)
    }

    func testConfirmationsNameTheConsequence() {
        XCTAssertTrue(KnowledgeIndexPresentation.rebuildMessage().contains("reads all folders again"))
        let message = KnowledgeIndexPresentation.deleteMessage(sizeText: "1.2 GB")
        XCTAssertTrue(message.contains("1.2 GB"))
        XCTAssertTrue(message.contains("Indexing stays paused"))
    }
}
