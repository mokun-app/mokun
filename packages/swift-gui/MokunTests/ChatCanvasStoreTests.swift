import XCTest
import SwiftUI
import MokunGUIKit
@testable import Mokun

@MainActor
final class ChatCanvasStoreTests: XCTestCase {
    func testOpenIsPerSessionAndCloseKeepsPin() {
        let store = ChatCanvasStore()
        store.open(path: "/tmp/a.html", sessionId: "s1")
        XCTAssertTrue(store.isOpen(for: "s1"))
        XCTAssertFalse(store.isExpanded(for: "s1"))
        XCTAssertEqual(store.pinPath(for: "s1"), "/tmp/a.html")
        XCTAssertFalse(store.isOpen(for: "s2"))

        store.open(path: "/tmp/b.html", sessionId: "s2")
        store.setExpanded(true, sessionId: "s2")
        XCTAssertTrue(store.isExpanded(for: "s2"))
        XCTAssertFalse(store.isExpanded(for: "s1"))

        store.close(sessionId: "s1")
        XCTAssertFalse(store.isOpen(for: "s1"))
        XCTAssertEqual(store.pinPath(for: "s1"), "/tmp/a.html")
        XCTAssertTrue(store.isOpen(for: "s2"))
    }

    func testOpenKeepsExpandedLayout() {
        let store = ChatCanvasStore()
        store.open(path: "/tmp/a.html", sessionId: "s1")
        store.setExpanded(true, sessionId: "s1")
        store.open(path: "/tmp/next.html", sessionId: "s1")
        XCTAssertTrue(store.isOpen(for: "s1"))
        XCTAssertTrue(store.isExpanded(for: "s1"))
        XCTAssertEqual(store.pinPath(for: "s1"), "/tmp/next.html")
        XCTAssertFalse(store.isShowingSource(for: "s1"))
    }

    func testClearingPinClosesCanvas() {
        let store = ChatCanvasStore()
        store.open(path: "/tmp/a.html", sessionId: "s1")
        store.setExpanded(true, sessionId: "s1")
        store.setPinPath(nil, sessionId: "s1")
        XCTAssertNil(store.pinPath(for: "s1"))
        XCTAssertFalse(store.isOpen(for: "s1"))
        XCTAssertFalse(store.isExpanded(for: "s1"))
    }

    func testExpandIgnoredWhenCanvasClosed() {
        let store = ChatCanvasStore()
        store.setExpanded(true, sessionId: "s1")
        XCTAssertFalse(store.isExpanded(for: "s1"))
        store.toggleExpanded(sessionId: "s1")
        XCTAssertFalse(store.isExpanded(for: "s1"))
    }

    func testCloseResetsExpanded() {
        let store = ChatCanvasStore()
        store.open(path: "/tmp/a.html", sessionId: "s1")
        store.setExpanded(true, sessionId: "s1")
        store.close(sessionId: "s1")
        store.open(path: "/tmp/a.html", sessionId: "s1")
        XCTAssertTrue(store.isOpen(for: "s1"))
        XCTAssertFalse(store.isExpanded(for: "s1"))
    }

    func testColumnIsPerSessionWhateverTheSurface() {
        let store = ChatCanvasStore()
        store.open(path: "/tmp/a.html", sessionId: "s1")
        XCTAssertTrue(store.isOpen(for: "s1"))
        XCTAssertFalse(store.isOpen(for: "code-1"), "another session has its own Canvas")
    }

    func testResolvePinDoesNotFallBackToAnotherFile() {
        let store = ChatCanvasStore()
        store.open(path: "/tmp/missing-canvas.html", sessionId: "s1")
        let other = InspectorArtifact(
            id: "/tmp/other.html",
            path: "/tmp/other.html",
            source: "Generated",
            origin: .generated
        )
        XCTAssertEqual(
            store.resolvePin(sessionId: "s1", artifacts: [other]),
            .missing(path: "/tmp/missing-canvas.html")
        )
        XCTAssertEqual(store.resolvePin(sessionId: "s2", artifacts: [other]), .idle)
    }

    func testResolvePinMatchesCatalogArtifact() {
        let store = ChatCanvasStore()
        let artifact = InspectorArtifact(
            id: "/tmp/dash.html",
            path: "/tmp/dash.html",
            source: "Generated",
            origin: .generated
        )
        store.open(path: "/tmp/dash.html", sessionId: "s1")
        XCTAssertEqual(store.resolvePin(sessionId: "s1", artifacts: [artifact]), .ready(artifact))
    }

    func testDeviceZoomAndReloadArePerSession() {
        let store = ChatCanvasStore()
        store.open(path: "/tmp/a.html", sessionId: "s1")
        store.setDevice(DesignPreviewDevice.phone.id, sessionId: "s1")
        store.setZoom(.scale(1.5), sessionId: "s1")
        store.reload(sessionId: "s1")
        XCTAssertEqual(store.device(for: "s1"), "phone")
        XCTAssertEqual(store.zoom(for: "s1"), .scale(1.5))
        XCTAssertEqual(store.reloadToken(for: "s1"), 1)
        XCTAssertEqual(store.device(for: "s2"), DesignPreviewDevice.fit.id)
        XCTAssertEqual(store.zoom(for: "s2"), .fit)
        XCTAssertEqual(store.reloadToken(for: "s2"), 0)
    }

    func testClosingThePinForgetsTheDeviceViewAndZoom() {
        let store = ChatCanvasStore()
        store.open(path: "/tmp/a.html", sessionId: "s1")
        store.setDevice("tablet", sessionId: "s1")
        store.setZoom(.scale(2), sessionId: "s1")
        store.setPinPath(nil, sessionId: "s1")
        XCTAssertEqual(store.device(for: "s1"), "fit")
        XCTAssertEqual(store.zoom(for: "s1"), .fit)
    }
}

final class ArtifactSourceTextTests: XCTestCase {
    func testLoadMissingFileReturnsMessage() {
        let url = URL(fileURLWithPath: "/tmp/mokun-missing-source-\(UUID().uuidString).html")
        XCTAssertEqual(ArtifactSourceText.load(from: url), "Could not read file.")
    }

    func testLoadReadsUtf8() throws {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-source-\(UUID().uuidString).html")
        try "<html>hi</html>".write(to: url, atomically: true, encoding: .utf8)
        defer { try? FileManager.default.removeItem(at: url) }
        XCTAssertEqual(ArtifactSourceText.load(from: url), "<html>hi</html>")
    }
}

final class ArtifactBoardEvidenceTests: XCTestCase {
    private let boardPage = """
    <html><head><script type="application/json" id="mokun-whiteboard-data">{"v":1,"spec":{"title":"Garden"}}</script></head></html>
    """

    private func page(_ html: String, record: String? = nil, sidecar: Bool) throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: folder) }
        let state = folder.appendingPathComponent(".mokun/specs", isDirectory: true)
        try FileManager.default.createDirectory(at: state, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent("plan.html")
        try Data(html.utf8).write(to: url)
        if let record { try Data(record.utf8).write(to: ArtifactMetadata.manifestURL(for: url)) }
        if sidecar { try Data("{}".utf8).write(to: state.appendingPathComponent("plan.html.whiteboard.json")) }
        return url
    }

    func testAnUnreadableRecordWithASidecarIsABoard() throws {
        XCTAssertTrue(ArtifactBoardEvidence.isWhiteboard(try page("<html></html>", record: "{ cut off", sidecar: true)))
    }

    func testAnUnreadableRecordWithoutASidecarIsAPage() throws {
        XCTAssertFalse(ArtifactBoardEvidence.isWhiteboard(try page(boardPage, record: "{ cut off", sidecar: false)))
    }

    func testAMissingRecordNeedsTheSidecarAndABoardPage() throws {
        XCTAssertTrue(ArtifactBoardEvidence.isWhiteboard(try page(boardPage, sidecar: true)))
        XCTAssertFalse(ArtifactBoardEvidence.isWhiteboard(try page("<html></html>", sidecar: true)))
        XCTAssertFalse(ArtifactBoardEvidence.isWhiteboard(try page(boardPage, sidecar: false)))
    }

    func testAReadableRecordDecidesAlone() throws {
        let board = #"{"spec":{"kind":"whiteboard"}}"#
        XCTAssertTrue(ArtifactBoardEvidence.isWhiteboard(try page("<html></html>", record: board, sidecar: false)))
        XCTAssertFalse(ArtifactBoardEvidence.isWhiteboard(try page(boardPage, record: #"{"title":"Plan"}"#, sidecar: true)))
    }
}

@MainActor
final class ComposerResizeTests: XCTestCase {
    func testComposerBarStaysOneRowAtEveryWidth() throws {
        let state = try PreviewFixtures.decodeAgentState()
        for mode in [MokunSurfaceMode.code, .chat] {
            func makeToolbar(generating: Bool) -> ChatInputToolbar { ChatInputToolbar(
                mode: mode, status: ComposerStatus(state), isConnected: true, isGenerating: generating,
                isStoppingLocally: false,
                canSend: true, isRecording: false, chatThinkingMode: "auto",
                isSavingThinkingMode: false,
                thinkingCapabilities: ChatThinkingCapabilities(
                    controllable: true, helpText: ""
                ),
                chatMcpServers: [], isSavingChatMcpServers: false,
                composerMcpServers: [], composerSkills: [],
                showTokenCounts: true,
                onAttach: {}, onPickWorkingFolder: {}, onToggleDictation: {},
                onStop: {}, onSend: {}, onSetThinkingMode: { _ in },
                onToggleMcpServer: { _ in },
                onInvokeSkill: { _ in }, onOpenMcpSettings: {}, onOpenSkillsSettings: {}
            ) }
            let toolbar = makeToolbar(generating: true)
            // Only labels drop with the tier; no control moves to a second row.
            let measured = ComposerWidthTier.allCases.map { tier -> CGSize in
                var bar = toolbar
                bar.tier = tier
                let root = bar.fixedSize()
                    .environment(MokunAppState())
                    .environment(MokunAPIService.shared)
                return NSHostingView(rootView: root).fittingSize
            }
            let heights = measured.map(\.height)
            XCTAssertEqual(Set(heights).count, 1, "bar height per tier: \(heights)")
            // Each tier needs no more than the one before; the narrowest also fits the narrowest chat
            // column once its model name truncates (the composer sits 24 pt in from each side of the column).
            let widths = measured.map(\.width)
            XCTAssertEqual(widths, widths.sorted(by: >), "bar width per tier: \(widths)")
            var compact = makeToolbar(generating: false)
            compact.tier = .compact
            let squeezed = NSHostingController(
                rootView: compact.environment(MokunAppState()).environment(MokunAPIService.shared)
            ).sizeThatFits(in: CGSize(width: 1, height: 400)).width
            let narrowestCard = MainShellLayout.companionChatMinWidth - ShellCardMetrics.inset - 2 * 24
            XCTAssertLessThanOrEqual(squeezed, narrowestCard - 2 * ComposerWidthTier.barInset, "compact bar squeezed: \(squeezed)")
            XCTAssertLessThanOrEqual(heights[0], 40)
        }
    }
}

@MainActor
final class CanvasTablePreviewTests: XCTestCase {
    func testCellsReadAsTheFileShowedThem() {
        XCTAssertEqual(MokunAPIService.tableCellText(NSNumber(value: 1200.0)), "1200")
        XCTAssertEqual(MokunAPIService.tableCellText(NSNumber(value: 2.5)), "2.5")
        XCTAssertEqual(MokunAPIService.tableCellText(kCFBooleanTrue as NSNumber), "TRUE")
        XCTAssertEqual(MokunAPIService.tableCellText(NSNull()), "")
        XCTAssertEqual(MokunAPIService.tableCellText("Miete"), "Miete")
    }

    func testDecodesARuntimeTable() {
        let table = MokunAPIService.tablePreview(from: [
            "name": "Kosten",
            "columns": ["Posten", "Betrag"],
            "rows": [["Miete", 1200], ["Strom", NSNull()]],
            "totalRows": 2
        ])
        XCTAssertEqual(table, TablePreview(name: "Kosten", columns: ["Posten", "Betrag"], rows: [["Miete", "1200"], ["Strom", ""]], totalRows: 2))
    }

    func testFooterSaysWhenRowsAreCapped() {
        let table = TablePreview(name: "t", columns: ["a"], rows: [["1"]], totalRows: 1)
        XCTAssertEqual(CanvasTableView.footer(for: table), "1 row · 1 column")
        let capped = TablePreview(name: "t", columns: ["a", "b"], rows: [["1", "2"]], totalRows: 2500)
        XCTAssertEqual(CanvasTableView.footer(for: capped), "2,500 rows · 2 columns · first 1 shown")
    }
}

@MainActor
final class CanvasChangesTests: XCTestCase {
    func testDecodesARuntimeChange() {
        let change = MokunAPIService.fileChangePreview(from: [
            "success": true,
            "label": "Polish the plan",
            "changedAt": 1_700_000_000_000.0,
            "compared": "document",
            "diff": "--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n",
            "additions": 1,
            "deletions": 1
        ])
        XCTAssertEqual(change.label, "Polish the plan")
        XCTAssertEqual(change.changedAt, Date(timeIntervalSince1970: 1_700_000_000))
        XCTAssertTrue(change.comparedAsDocument)
        XCTAssertFalse(change.created)
        XCTAssertNotNil(ToolDiffPreviewData.parse(toolName: nil, text: "", structuredDiff: change.diff))
    }

    func testSummaryNamesCountsRunAndWhatWasCompared() {
        let change = FileChangePreview(
            label: "Polish the plan", changedAt: nil, created: false, comparedAsDocument: true,
            diff: "", additions: 12, deletions: 3, truncated: true
        )
        XCTAssertEqual(CanvasChangesView.summary(for: change), "+12 −3 · Polish the plan · compared as text · diff cut short")
        let created = FileChangePreview(
            label: "Write it", changedAt: nil, created: true, comparedAsDocument: false,
            diff: "", additions: 0, deletions: 0, truncated: false
        )
        XCTAssertEqual(CanvasChangesView.summary(for: created), "Write it")
    }
}

@MainActor
final class CanvasMediaTests: XCTestCase {
    func testTimestampsReadLikeAPlayer() {
        XCTAssertEqual(CanvasMediaView.timestamp(0), "00:00")
        XCTAssertEqual(CanvasMediaView.timestamp(83.7), "01:23")
        XCTAssertEqual(CanvasMediaView.timestamp(3725), "1:02:05")
    }

    func testDecodesACachedTranscript() {
        let transcript = MokunAPIService.mediaTranscript(from: [
            "success": true,
            "available": true,
            "folderTranscriptionOn": false,
            "locale": "de-DE",
            "lines": [["seconds": 7, "text": "Umsatz plus zwölf Prozent."], ["text": "no time"]]
        ])
        XCTAssertEqual(transcript.locale, "de-DE")
        XCTAssertEqual(transcript.lines, [MediaTranscript.Line(seconds: 7, text: "Umsatz plus zwölf Prozent.")])
    }

    func testSaysHowATranscriptComesAboutWithoutStartingOne() {
        let none = MediaTranscript(available: false, folderTranscriptionOn: false, locale: nil, lines: [])
        XCTAssertTrue(CanvasMediaView.missingText(none).hasPrefix("Ask the agent"))
        let queued = MediaTranscript(available: false, folderTranscriptionOn: true, locale: nil, lines: [])
        XCTAssertTrue(CanvasMediaView.missingText(queued).contains("background"))
    }
}
