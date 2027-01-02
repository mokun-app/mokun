import AppKit
import Network
import SwiftUI
import XCTest
@testable import Mokun

/// Where the laid-out transcript rows sit relative to the clip, in document-top terms.
struct PerfScrollSnapshot {
    struct Row { let id: String; let top: CGFloat; let bottom: CGFloat }
    var clipTop: CGFloat = 0
    var visibleHeight: CGFloat = 0
    var documentHeight: CGFloat = 0
    var rows: [Row] = []

    var distanceFromBottom: CGFloat { max(0, documentHeight - visibleHeight - clipTop) }

    /// Height of the clip covered by laid-out rows.
    var coveredHeight: CGFloat {
        let lo = clipTop, hi = clipTop + visibleHeight
        var covered: CGFloat = 0
        var cursor = lo
        for row in rows.sorted(by: { $0.top < $1.top }) {
            let top = max(row.top, cursor), bottom = min(row.bottom, hi)
            if bottom > top { covered += bottom - top; cursor = bottom }
        }
        return covered
    }

    var uncoveredHeight: CGFloat { max(0, visibleHeight - coveredHeight) }
    var intersectingRows: Int { rows.filter { $0.bottom > clipTop && $0.top < clipTop + visibleHeight }.count }
    var isBlank: Bool { intersectingRows == 0 }
    var lowestRowBottom: CGFloat { rows.map(\.bottom).max() ?? 0 }
}

@MainActor
enum PerfScrollCache {
    static weak var scrollView: NSScrollView?
}

extension PerfHarness {
    private func probes() -> [ChatRowAnchorProbe.ProbeView] {
        var found: [ChatRowAnchorProbe.ProbeView] = []
        func walk(_ view: NSView) {
            if let probe = view as? ChatRowAnchorProbe.ProbeView, probe.window != nil { found.append(probe) }
            view.subviews.forEach(walk)
        }
        walk(host)
        return found
    }

    /// The transcript's scroll view. Found through a row probe, then remembered: during a big
    /// jump every row can be unmounted for a frame, and that frame must still be measurable.
    func chatScrollView() -> NSScrollView? {
        if let found = probes().compactMap(\.enclosingScrollView).first {
            PerfScrollCache.scrollView = found
            return found
        }
        return PerfScrollCache.scrollView
    }

    /// A harness showing a first 120-row chat, with no remembered scroll view.
    static func scrollFixture() throws -> PerfHarness {
        PerfScrollCache.scrollView = nil
        let first = try PerfFixtures.stateJSON(sessionId: "scroll_first", messages: PerfShape.manyRows120x600KB.messages(prefix: "f", seed: 1))
        return try PerfHarness(initial: first)
    }

    /// Switches to a fresh chat of `shape` and returns its session id.
    func open(_ shape: PerfShape, rep: Int) async throws -> String {
        let id = "scroll_\(shape.rawValue)_\(rep)"
        let state = try PerfFixtures.stateJSON(sessionId: id, messages: shape.messages(prefix: id, seed: UInt64(30 + rep)))
        await deliver(PerfFixtures.envelope("state", state))
        return id
    }

    func scrollSnapshot() -> PerfScrollSnapshot? {
        guard let scrollView = chatScrollView(), let document = scrollView.documentView else { return nil }
        let clip = scrollView.contentView
        var snap = PerfScrollSnapshot()
        snap.visibleHeight = clip.bounds.height
        snap.documentHeight = document.frame.height
        snap.clipTop = document.isFlipped ? clip.bounds.minY : snap.documentHeight - clip.bounds.maxY
        for probe in probes() where probe.isDescendant(of: document) {
            let rect = probe.convert(probe.bounds, to: document)
            guard rect.height > 0 else { continue }
            let top = document.isFlipped ? rect.minY : snap.documentHeight - rect.maxY
            snap.rows.append(.init(id: probe.rowId, top: top, bottom: top + rect.height))
        }
        return snap
    }

    func setClipTop(_ top: CGFloat) {
        guard let scrollView = chatScrollView(), let document = scrollView.documentView else { return }
        let clip = scrollView.contentView
        let maxTop = max(0, document.frame.height - clip.bounds.height)
        let clamped = min(maxTop, max(0, top))
        let originY = clip.isFlipped ? clamped : document.frame.height - clip.bounds.height - clamped
        clip.scroll(to: NSPoint(x: clip.bounds.origin.x, y: originY))
        scrollView.reflectScrolledClipView(clip)
    }

    /// One display frame: a pause of `frameMs`, then a forced layout and display.
    func frame(_ frameMs: Int = 16) async {
        try? await Task.sleep(for: .milliseconds(frameMs))
        host.layoutSubtreeIfNeeded()
        host.displayIfNeeded()
    }

    /// Browse intent as the app reports it when AppKit starts a live scroll (a clip move alone is not, while the
    /// tail anchor pulls the clip back).
    @discardableResult
    func sendWheel() -> Bool {
        var found = false
        func walk(_ view: NSView) {
            if let observer = view as? ChatScrollIntentObserver.ScrollIntentNSView {
                observer.onUserScroll()
                found = true
            }
            view.subviews.forEach(walk)
        }
        walk(host)
        return found
    }

    /// Clicks the Jump-to-latest capsule (bottom centre of the transcript clip). SwiftUI buttons
    /// answer to a click in a key window only.
    func pressJumpToLatest(yOffset: CGFloat) -> Bool {
        guard let scrollView = chatScrollView() else { return false }
        window.makeKeyAndOrderFront(nil)
        let inWindow = scrollView.convert(scrollView.bounds, to: nil)
        let point = NSPoint(x: inWindow.midX, y: inWindow.minY + yOffset)
        for type in [NSEvent.EventType.mouseMoved, .leftMouseDown, .leftMouseUp] {
            guard let event = NSEvent.mouseEvent(
                with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1
            ) else { return false }
            window.sendEvent(event)
        }
        return true
    }
}

/// Scroll scenarios against the real `ContentView`. Opt-in like `TranscriptPerformanceBenchmarks`
/// (`TEST_RUNNER_MOKUN_PERF=1`).
@MainActor
final class TranscriptScrollBenchmarks: XCTestCase {
    private static var report: [String: Any] = [:]
    private let env = ProcessInfo.processInfo.environment

    override func setUpWithError() throws {
        try XCTSkipUnless(env["MOKUN_PERF"] == "1", "Set TEST_RUNNER_MOKUN_PERF=1 to run the benchmarks")
    }

    override func tearDown() async throws {
        guard env["MOKUN_PERF"] == "1", let path = env["MOKUN_PERF_OUT"],
              let data = try? JSONSerialization.data(withJSONObject: Self.report, options: [.prettyPrinted, .sortedKeys])
        else { return }
        try? data.write(to: URL(fileURLWithPath: path))
    }

    private var repetitions: Int { Int(env["MOKUN_PERF_REPS"] ?? "") ?? 5 }

    private func record(_ key: String, _ value: [String: Any]) {
        Self.report[key] = value
        print("PERF \(key) \(value.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: " "))")
    }

    /// Distance of the Jump-to-latest capsule's centre above the transcript's bottom edge.
    private static let jumpButtonOffset: CGFloat = 36

    private static let shapes: [PerfShape] = [.manyRows120x600KB, .longTail40rows600KBLast]

    // MARK: Open to tail

    func testOpenToTail() async throws {
        let harness = try PerfHarness.scrollFixture()
        defer { harness.close() }
        await harness.settle()
        for shape in Self.shapes {
            var tailWall: [Double] = [], settledWall: [Double] = [], blank: [Double] = [], gap: [Double] = []
            var finalDistance: [Double] = [], finalUncovered: [Double] = [], mounted: [Double] = [], reached = 0
            var lostTail: [Double] = []
            for rep in 0..<repetitions {
                let wall0 = PerfClock.wall()
                _ = try await harness.open(shape, rep: rep)
                var probeWall = 0.0
                var tailAt: Double?
                var blankFrames = 0, gapFrames = 0, lost = 0
                var last = PerfScrollSnapshot()
                var changedAt = PerfClock.wall()
                var previous = harness.signature()
                while PerfClock.wall() - wall0 < 20_000, tailAt == nil || PerfClock.wall() - changedAt < 600 {
                    await harness.flush()
                    let p0 = PerfClock.wall()
                    let snap = harness.scrollSnapshot()
                    let sig = harness.signature()
                    probeWall += PerfClock.wall() - p0
                    if sig != previous { previous = sig; changedAt = PerfClock.wall() }
                    guard let snap else { continue }
                    last = snap
                    let atTail = snap.distanceFromBottom <= 12
                    let lastRowShown = snap.lowestRowBottom >= snap.documentHeight - 24 && snap.intersectingRows > 0
                    if tailAt == nil, atTail, lastRowShown, snap.documentHeight > snap.visibleHeight {
                        tailAt = PerfClock.wall() - wall0 - probeWall
                    }
                    if tailAt != nil {
                        if !atTail { lost += 1 }
                        if snap.isBlank { blankFrames += 1 }
                        if snap.uncoveredHeight > 0.25 * snap.visibleHeight { gapFrames += 1 }
                    }
                }
                if let tailAt { tailWall.append(tailAt); reached += 1 }
                settledWall.append(changedAt - wall0 - probeWall)
                blank.append(Double(blankFrames)); gap.append(Double(gapFrames)); lostTail.append(Double(lost))
                finalDistance.append(last.distanceFromBottom)
                finalUncovered.append(last.uncoveredHeight)
                mounted.append(Double(last.rows.count))
                await harness.settle()
            }
            record("open_\(shape.rawValue)", [
                "reachedTail": "\(reached)/\(repetitions)",
                "tailWallMs": PerfStats(tailWall).json, "settledWallMs": PerfStats(settledWall).json,
                "blankFramesAfterTail": PerfStats(blank).json, "gapFramesAfterTail": PerfStats(gap).json,
                "framesOffTailAfterReach": PerfStats(lostTail).json,
                "finalDistanceFromBottom": PerfStats(finalDistance).json,
                "finalUncoveredPt": PerfStats(finalUncovered).json, "mountedRows": PerfStats(mounted).json
            ])
        }
    }

    // MARK: Scroll up, jump to latest

    private struct ScrollRun {
        var blankFrames = 0, gapFrames = 0
        var maxUncovered: CGFloat = 0
        var cpu: [Double] = []
        var frames = 0
        var wheelHits = 0
        var maxJitter: CGFloat = 0
    }

    private func scrollUp(_ harness: PerfHarness, total: CGFloat, steps: Int) async -> ScrollRun {
        var run = ScrollRun()
        let delta = total / CGFloat(steps)
        for _ in 0..<steps {
            guard let before = harness.scrollSnapshot() else { break }
            let cost = await PerfClock.measureAsync {
                run.wheelHits += harness.sendWheel() ? 1 : 0
                harness.setClipTop(before.clipTop - delta)
                await harness.frame()
            }
            guard let snap = harness.scrollSnapshot() else { break }
            // Scrolling up by `moved` slides every laid-out row down by exactly that much.
            let moved = before.clipTop - snap.clipTop
            for row in snap.rows {
                guard let old = before.rows.first(where: { $0.id == row.id }) else { continue }
                let slide = (row.top - snap.clipTop) - (old.top - before.clipTop)
                run.maxJitter = max(run.maxJitter, abs(slide - moved))
            }
            run.frames += 1
            run.cpu.append(cost.cpu)
            if snap.isBlank { run.blankFrames += 1 }
            if snap.uncoveredHeight > 0.25 * snap.visibleHeight { run.gapFrames += 1 }
            run.maxUncovered = max(run.maxUncovered, snap.uncoveredHeight)
        }
        return run
    }

    func testScrollUpAndJumpToLatest() async throws {
        let harness = try PerfHarness.scrollFixture()
        defer { harness.close() }
        await harness.settle()
        for shape in Self.shapes {
            for (label, steps, total) in [("wheel50", 40, 2_000 as CGFloat), ("flick200", 10, 2_000), ("long100", 100, 10_000)] {
                var blank: [Double] = [], gap: [Double] = [], maxUncovered: [Double] = [], cpu: [Double] = []
                var landing: [Double] = [], landingMs: [Double] = [], landingUncovered: [Double] = [], jumpBlank: [Double] = []
                var landed = 0
                var driftAfter: [Double] = []
                var wheelHits = 0
                var jitter: [Double] = []
                for rep in 0..<repetitions {
                    _ = try await harness.open(shape, rep: rep)
                    await harness.settle()
                    let run = await scrollUp(harness, total: total, steps: steps)
                    blank.append(Double(run.blankFrames)); gap.append(Double(run.gapFrames))
                    maxUncovered.append(Double(run.maxUncovered)); cpu += run.cpu; wheelHits += run.wheelHits; jitter.append(Double(run.maxJitter))
                    // Reading position must hold once the scroll stops.
                    let resting = harness.scrollSnapshot()
                    for _ in 0..<12 { await harness.frame() }
                    if let resting, let after = harness.scrollSnapshot() {
                        driftAfter.append(abs(after.clipTop - resting.clipTop))
                    }
                    let started = PerfClock.wall()
                    _ = harness.pressJumpToLatest(yOffset: Self.jumpButtonOffset)
                    var landedAt: Double?
                    var jumpBlankFrames = 0
                    var lastSnap = PerfScrollSnapshot()
                    while PerfClock.wall() - started < 4_000 {
                        await harness.frame()
                        guard let snap = harness.scrollSnapshot() else { continue }
                        lastSnap = snap
                        if snap.isBlank { jumpBlankFrames += 1 }
                        if landedAt == nil, snap.distanceFromBottom <= 12 { landedAt = PerfClock.wall() - started }
                        if landedAt != nil, PerfClock.wall() - started - (landedAt ?? 0) > 500 { break }
                    }
                    if let landedAt { landed += 1; landingMs.append(landedAt) }
                    landing.append(lastSnap.distanceFromBottom)
                    landingUncovered.append(lastSnap.uncoveredHeight)
                    jumpBlank.append(Double(jumpBlankFrames))
                }
                record("scroll_\(label)_\(shape.rawValue)", [
                    "frames": steps, "wheelHits": wheelHits,
                    "blankFrames": PerfStats(blank).json, "gapFrames": PerfStats(gap).json,
                    "maxUncoveredPt": PerfStats(maxUncovered).json, "maxRowJitterPt": PerfStats(jitter).json, "frameMainCpuMs": PerfStats(cpu).json,
                    "restingDriftPt": PerfStats(driftAfter).json,
                    "jumpLanded": "\(landed)/\(repetitions)", "jumpLandingMs": PerfStats(landingMs).json,
                    "jumpFinalDistancePt": PerfStats(landing).json, "jumpFinalUncoveredPt": PerfStats(landingUncovered).json,
                    "jumpBlankFrames": PerfStats(jumpBlank).json
                ])
            }
        }
    }

    // MARK: Jump to the document top, older-window prepend

    /// One flick from the tail to the top of the loaded window (the scroller thumb dragged all the
    /// way up): how many frames the transcript stays blank, then how far the reading row moves
    /// while the older window is prepended.
    func testJumpToTopAndPrepend() async throws {
        let harness = try PerfHarness.scrollFixture()
        defer { harness.close() }
        await harness.settle()
        var shifts: [Double] = [], blankJump: [Double] = [], toCover: [Double] = [], uncovered: [Double] = []
        var growth: [Double] = [], blankPrepend: [Double] = [], covered = 0
        for rep in 0..<repetitions {
            _ = try await harness.open(.manyRows120x600KB, rep: rep)
            await harness.settle()
            harness.sendWheel()
            harness.setClipTop(0)
            var blank = 0, coverFrame: Int?
            let docBefore = harness.scrollSnapshot()?.documentHeight ?? 0
            for frame in 1...90 {
                await harness.frame()
                guard let snap = harness.scrollSnapshot() else { continue }
                if snap.isBlank { blank += 1 }
                if coverFrame == nil, snap.uncoveredHeight <= 0.25 * snap.visibleHeight { coverFrame = frame }
            }
            blankJump.append(Double(blank))
            if let coverFrame { toCover.append(Double(coverFrame)); covered += 1 }
            uncovered.append(Double(harness.scrollSnapshot()?.uncoveredHeight ?? -1))
            // Reading row, then wait for the older window to arrive above it.
            guard let before = harness.scrollSnapshot(), let reading = before.rows
                .filter({ $0.bottom > before.clipTop })
                .min(by: { $0.top < $1.top }) else { continue }
            let offsetBefore = reading.top - before.clipTop
            var maxShift: CGFloat = 0
            var blankFrames = 0
            for _ in 0..<90 {
                await harness.frame()
                guard let snap = harness.scrollSnapshot() else { continue }
                if snap.isBlank { blankFrames += 1 }
                if let row = snap.rows.first(where: { $0.id == reading.id }) {
                    maxShift = max(maxShift, abs((row.top - snap.clipTop) - offsetBefore))
                }
            }
            growth.append(Double((harness.scrollSnapshot()?.documentHeight ?? 0) - docBefore))
            shifts.append(Double(maxShift)); blankPrepend.append(Double(blankFrames))
        }
        record("jumpToTop_manyRows120x600KB", [
            "coveredWithin90Frames": "\(covered)/\(repetitions)",
            "framesToCover": PerfStats(toCover).json, "blankFramesDuringJump": PerfStats(blankJump).json,
            "uncoveredAfter90FramesPt": PerfStats(uncovered).json,
            "documentGrowthPt": PerfStats(growth).json,
            "readingRowMaxShiftPt": PerfStats(shifts).json, "blankFramesAfterwards": PerfStats(blankPrepend).json
        ])
    }

    // MARK: Streaming

    /// A turn streams in while the reader sits at the tail (the clip must stay on it) or reads
    /// 1,500 pt above it (the clip must not move).
    func testStreamingKeepsPosition() async throws {
        let rows = PerfShape.manyRows120x600KB.messages(prefix: "st", seed: 1)
        let live = PerfStream.liveTranscript(rows)
        let tool = "workspace_read"
        for scrolledUp in [false, true] {
            let id = "chat_stream_pos_\(scrolledUp)"
            let first = try PerfFixtures.stateJSON(sessionId: id, messages: live, extra: PerfStream.liveFields(activeTool: tool))
            let (frames, _) = try PerfStream.frames(sessionId: id, transcript: live, count: 240, seed: 99, activeTool: tool)
            let harness = try PerfHarness(initial: first)
            defer { harness.close() }
            await harness.settle()
            PerfScrollCache.scrollView = nil
            for _ in 0..<5 { await harness.frame() }
            var startTop: CGFloat = 0
            if scrolledUp {
                _ = await scrollUp(harness, total: 1_500, steps: 15)
                for _ in 0..<10 { await harness.frame() }
                startTop = harness.scrollSnapshot()?.clipTop ?? 0
            }
            let startSnap = harness.scrollSnapshot()
            var offTail = 0, blank = 0
            var trace: [String] = []
            var worst: CGFloat = 0
            // The row at the clip top while the reader reads; how far it slides on screen.
            let reading = startSnap?.rows.filter { $0.bottom > startSnap?.clipTop ?? 0 }.min { $0.top < $1.top }
            let readingOffset = reading.map { $0.top - (startSnap?.clipTop ?? 0) }
            var readingSlide: CGFloat = 0, readingMissing = 0
            var cpu: [Double] = []
            for frame in frames {
                let cost = await PerfClock.measureAsync {
                    await harness.deliver(frame.text)
                    await harness.frame()
                }
                cpu.append(cost.cpu)
                guard let snap = harness.scrollSnapshot() else { continue }
                if trace.count < 40 {
                    trace.append("\(frame.kind.rawValue):clip\(Int(snap.clipTop)) doc\(Int(snap.documentHeight)) rows\(snap.rows.sorted { $0.top < $1.top }.map { "\(Int($0.top))-\(Int($0.bottom))" })")
                }
                if snap.isBlank { blank += 1 }
                if scrolledUp {
                    worst = max(worst, abs(snap.clipTop - startTop))
                    if let reading, let readingOffset, let row = snap.rows.first(where: { $0.id == reading.id }) {
                        readingSlide = max(readingSlide, abs((row.top - snap.clipTop) - readingOffset))
                    } else {
                        readingMissing += 1
                    }
                } else {
                    if snap.distanceFromBottom > 24 { offTail += 1 }
                    worst = max(worst, snap.distanceFromBottom)
                }
            }
            let endSnap = harness.scrollSnapshot()
            if let out = env["MOKUN_PERF_OUT"], let rep = harness.host.bitmapImageRepForCachingDisplay(in: harness.host.bounds) {
                harness.host.cacheDisplay(in: harness.host.bounds, to: rep)
                try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: out + ".\(scrolledUp).png"))
            }
            record("streaming_position_\(scrolledUp ? "scrolledUp" : "atTail")", [
                "trace": trace.joined(separator: "\n        "),
                "startClipDoc": "\(startSnap?.clipTop ?? -1) / \(startSnap?.documentHeight ?? -1)",
                "endClipDoc": "\(endSnap?.clipTop ?? -1) / \(endSnap?.documentHeight ?? -1)",
                "startRows": (startSnap?.rows.sorted { $0.top < $1.top }.map { "\(Int($0.top))-\(Int($0.bottom))" } ?? []).joined(separator: " "),
                "endRows": (endSnap?.rows.sorted { $0.top < $1.top }.map { "\(Int($0.top))-\(Int($0.bottom))" } ?? []).joined(separator: " "),
                "frames": frames.count,
                scrolledUp ? "maxClipDriftPt" : "maxDistanceFromBottomPt": Double(worst),
                "readingRowMaxSlidePt": Double(readingSlide), "framesReadingRowUnmounted": readingMissing,
                "framesOffTail": offTail, "blankFrames": blank, "frameMainCpuMs": PerfStats(cpu).json
            ])
        }
    }
}

// MARK: - Flick to the document top (always on)

/// The viewport slice follows the clip: after a flick from the tail to the top of the loaded
/// window (the scroller thumb dragged all the way up), and while a long live turn streams in
/// below a reader scrolled up in a transcript of short rows.
@MainActor
final class TranscriptViewportCoverageTests: XCTestCase {
    /// Frames (16 ms each) allowed between the flick and the first covered frame.
    private static let coverDeadlineFrames = 12

    func testFlickFromTailToTopMountsRowsUnderClip() async throws {
        let harness = try PerfHarness.scrollFixture()
        defer { harness.close() }
        await harness.settle()
        _ = try await harness.open(.manyRows120x600KB, rep: 0)
        await harness.settle()

        var atTail = harness.scrollSnapshot()
        for _ in 0..<200 {
            if let snap = atTail, snap.documentHeight > snap.visibleHeight, snap.distanceFromBottom <= 12,
               snap.lowestRowBottom >= snap.documentHeight - 24, snap.intersectingRows > 0 { break }
            await harness.frame()
            atTail = harness.scrollSnapshot()
        }
        let tail = try XCTUnwrap(atTail)
        XCTAssertLessThanOrEqual(tail.distanceFromBottom, 12, "the chat did not open on its tail")

        harness.sendWheel()
        harness.setClipTop(0)

        var firstCovered: Int?
        var blankAfterCover = 0
        var last = tail
        for frame in 1...90 {
            await harness.frame()
            guard let snap = harness.scrollSnapshot() else { continue }
            last = snap
            if snap.isBlank {
                if firstCovered != nil { blankAfterCover += 1 }
            } else if firstCovered == nil {
                firstCovered = frame
            }
        }
        let rows = last.rows.sorted { $0.top < $1.top }
        let detail = "clipTop=\(Int(last.clipTop)) visible=\(Int(last.visibleHeight)) document=\(Int(last.documentHeight)) "
            + "rows=\(rows.map { "\(Int($0.top))-\(Int($0.bottom))" })"
        let covered = try XCTUnwrap(firstCovered, "the transcript stayed blank for 90 frames: \(detail)")
        XCTAssertLessThanOrEqual(covered, Self.coverDeadlineFrames, detail)
        XCTAssertEqual(blankAfterCover, 0, "the transcript went blank again after it was covered: \(detail)")
        XCTAssertGreaterThan(last.intersectingRows, 0, detail)
    }

    /// A jump to a message far outside the mounted slice (outline, find, search hit) mounts the rows around
    /// its target only, never the loaded window, and lands the target's row inside the clip.
    func testJumpToAFarMessageMountsOnlyTheRowsAroundItAndLandsIt() async throws {
        let harness = try PerfHarness.scrollFixture()
        defer { harness.close() }
        await harness.settle()
        let id = "jump_far"
        let messages = PerfFixtures.transcript(prefix: id, rows: 300, assistantBytes: 1_500, seed: 8)
        await harness.deliver(PerfFixtures.envelope("state", try PerfFixtures.stateJSON(sessionId: id, messages: messages)))
        await harness.settle()
        for _ in 0..<30 { await harness.frame() }

        let state = try XCTUnwrap(harness.api.currentState)
        let blocks = ChatTimelineBuilder(mode: .chat, sessionId: id).build(messages: state.messages)
        let table = ChatOutlineRowTable(blocks: blocks, loadedCount: blocks.count)
        XCTAssertGreaterThan(table.itemIds.count, 150)

        // A plain user row, an assistant answer inside a turn, a plain assistant row.
        for target in ["\(id)_m61", "\(id)_m62", "\(id)_m202"] {
            let rowId = table.itemIds[try XCTUnwrap(table.rowByMessageId[target])]
            harness.appState.highlightMessageId = target
            var peak = 0
            for _ in 0..<60 {
                await harness.frame()
                peak = max(peak, harness.scrollSnapshot()?.rows.count ?? 0)
            }
            let snap = try XCTUnwrap(harness.scrollSnapshot())
            let detail = "target=\(target) row=\(rowId) clipTop=\(Int(snap.clipTop)) visible=\(Int(snap.visibleHeight)) "
                + "rows=\(snap.rows.sorted { $0.top < $1.top }.map { "\($0.id):\(Int($0.top))-\(Int($0.bottom))" })"
            let row = try XCTUnwrap(snap.rows.first { $0.id == rowId }, "the target row is not mounted: \(detail)")
            XCTAssertTrue(
                row.bottom > snap.clipTop && row.top < snap.clipTop + snap.visibleHeight,
                "the target row is outside the clip: \(detail)"
            )
            XCTAssertNil(harness.appState.highlightMessageId)
            XCTAssertLessThan(peak, 70, "the jump mounted \(peak) of \(table.itemIds.count) rows: \(detail)")
        }
    }

    /// A search hit is picked while another chat is open: that chat leaves the aim alone, the one it names opens there.
    func testAChatOpenedFromASearchHitLandsOnItsMessage() async throws {
        let harness = try PerfHarness.scrollFixture()
        defer { harness.close() }
        await harness.settle()
        let messages = { PerfFixtures.transcript(prefix: $0, rows: 120, assistantBytes: 1_500, seed: 8) }
        await harness.deliver(PerfFixtures.envelope("state", try PerfFixtures.stateJSON(sessionId: "open", messages: messages("open"))))
        await harness.settle()

        harness.appState.highlightMessage("aimed_m21", inSession: "aimed")
        for _ in 0..<10 { await harness.frame() }
        XCTAssertEqual(harness.appState.highlightMessageId, "aimed_m21")

        await harness.deliver(PerfFixtures.envelope("state", try PerfFixtures.stateJSON(sessionId: "aimed", messages: messages("aimed"))))
        await harness.settle()
        for _ in 0..<60 { await harness.frame() }
        try assertLanded(on: "aimed_m21", in: harness)
    }

    /// The hit lies before the loaded part of the chat: its page is fetched, and the chat opens on it all the same.
    func testAChatOpenedFromASearchHitFetchesAnOlderMessage() async throws {
        let harness = try PerfHarness.scrollFixture()
        defer { harness.close() }
        await harness.settle()
        let messages = PerfFixtures.transcript(prefix: "aimed", rows: 120, assistantBytes: 1_500, seed: 8)
        let server = try await OlderPageServer(page: Array(messages.prefix(60)))
        let usual = harness.api.baseURL
        harness.api.baseURL = server.baseURL
        defer { (harness.api.baseURL, server.listener.newConnectionHandler) = (usual, nil); server.listener.cancel() }

        harness.appState.highlightMessage("aimed_m21", inSession: "aimed")
        let opened = try PerfFixtures.stateJSON(
            sessionId: "aimed", messages: Array(messages.suffix(60)), extra: ["transcriptOlderAvailable": true])
        // The switch paints the newest messages it has kept first; they do not say whether there are older ones.
        let kept = try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: opened)).messages
        harness.api.sessionMessageCache["aimed"] = kept
        XCTAssertTrue(harness.api.beginOptimisticSwitch(to: "aimed"))
        XCTAssertTrue(harness.api.paintOptimisticSwitch(to: "aimed"))
        for _ in 0..<30 { await harness.frame() }
        await harness.deliver(PerfFixtures.envelope("state", opened))
        await harness.settle()
        for _ in 0..<120 { await harness.frame() }
        try assertLanded(on: "aimed_m21", in: harness)
    }

    private func assertLanded(on messageId: String, in harness: PerfHarness) throws {
        let state = try XCTUnwrap(harness.api.currentState)
        let blocks = ChatTimelineBuilder(mode: .chat, sessionId: state.sessionId ?? "").build(messages: state.messages)
        let table = ChatOutlineRowTable(blocks: blocks, loadedCount: blocks.count)
        let rowId = table.itemIds[try XCTUnwrap(table.rowByMessageId[messageId], "the message was not fetched")]
        let snap = try XCTUnwrap(harness.scrollSnapshot())
        let row = try XCTUnwrap(snap.rows.first { $0.id == rowId }, "the target row is not mounted")
        XCTAssertTrue(row.bottom > snap.clipTop && row.top < snap.clipTop + snap.visibleHeight)
        XCTAssertNil(harness.appState.highlightMessageId)
    }

    private func messageField(in view: NSView) -> SendableTextView? {
        if let field = view as? SendableTextView { return field }
        for child in view.subviews {
            if let field = messageField(in: child) { return field }
        }
        return nil
    }

    private func press(_ key: NSEvent.SpecialKey, in field: SendableTextView) {
        let typed = String(key.unicodeScalar)
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: field.window?.windowNumber ?? 0,
            context: nil, characters: typed, charactersIgnoringModifiers: typed, isARepeat: false, keyCode: 0
        ) else { return XCTFail("no key event") }
        field.keyDown(with: event)
    }

    func testPageKeysInTheMessageFieldScrollTheTranscript() async throws {
        let harness = try PerfHarness.scrollFixture()
        defer { harness.close() }
        await harness.settle()
        let messages = PerfFixtures.transcript(prefix: "keys", rows: 60, assistantBytes: 1_500, seed: 8)
        await harness.deliver(PerfFixtures.envelope("state", try PerfFixtures.stateJSON(sessionId: "keys", messages: messages)))
        await harness.settle()
        for _ in 0..<30 { await harness.frame() }
        let composer = try XCTUnwrap(messageField(in: harness.host))
        var seen: [PerfScrollSnapshot] = []
        for key in [NSEvent.SpecialKey.pageUp, .pageUp, .pageDown, .home, .end, .home] {
            // The last Home meets a draft and belongs to its text.
            if seen.count == 5 { composer.string = "A draft" }
            press(key, in: composer)
            for _ in 0..<40 { await harness.frame() }
            seen.append(try XCTUnwrap(harness.scrollSnapshot()))
        }
        let half = seen[0].visibleHeight / 2
        XCTAssertGreaterThan(seen[0].distanceFromBottom, half)
        XCTAssertGreaterThan(seen[1].distanceFromBottom, seen[0].distanceFromBottom + half)
        XCTAssertLessThan(seen[2].distanceFromBottom, seen[1].distanceFromBottom - half)
        XCTAssertLessThan(seen[3].clipTop, 12)
        XCTAssertLessThan(seen[4].distanceFromBottom, 12)
        XCTAssertLessThan(seen[5].distanceFromBottom, 12)
    }

    /// Opening a chat issues one programmatic scroll; the anchor registry carries the clip the rest of the way.
    func testOpeningAChatEndsAtTheTail() async throws {
        let harness = try PerfHarness.scrollFixture()
        defer { harness.close() }
        await harness.settle()
        _ = try await harness.open(.manyRows120x600KB, rep: 1)
        await harness.settle()
        for _ in 0..<30 { await harness.frame() }
        let snap = try XCTUnwrap(harness.scrollSnapshot())
        XCTAssertGreaterThan(snap.documentHeight, snap.visibleHeight)
        XCTAssertLessThanOrEqual(
            snap.distanceFromBottom, ChatRenderState.followTailThreshold,
            "clipTop=\(Int(snap.clipTop)) visible=\(Int(snap.visibleHeight)) document=\(Int(snap.documentHeight))"
        )
    }

    /// While following, the live turn growing below the clip is a layout change the anchor registry answers.
    func testStreamingAtTheTailStaysWithinFollowThreshold() async throws {
        let rows = PerfFixtures.transcript(prefix: "sf", rows: 40, assistantBytes: 1_500, seed: 6)
        let live = PerfStream.liveTranscript(rows)
        let tool = "workspace_read"
        let id = "chat_stream_follow"
        let first = try PerfFixtures.stateJSON(sessionId: id, messages: live, extra: PerfStream.liveFields(activeTool: tool))
        let (frames, _) = try PerfStream.frames(sessionId: id, transcript: live, count: 60, seed: 99, activeTool: tool)
        let harness = try PerfHarness(initial: first)
        defer { harness.close() }
        await harness.settle()
        PerfScrollCache.scrollView = nil
        for _ in 0..<5 { await harness.frame() }

        var worst: CGFloat = 0
        var last = try XCTUnwrap(harness.scrollSnapshot())
        for frame in frames {
            await harness.deliver(frame.text)
            await harness.frame()
            guard let snap = harness.scrollSnapshot() else { continue }
            last = snap
            worst = max(worst, snap.distanceFromBottom)
        }
        XCTAssertLessThanOrEqual(
            worst, ChatRenderState.followTailThreshold,
            "clipTop=\(Int(last.clipTop)) visible=\(Int(last.visibleHeight)) document=\(Int(last.documentHeight))"
        )
    }

    func testStreamingTurnBelowAReaderKeepsRowsUnderTheClip() async throws {
        let rows = PerfFixtures.transcript(prefix: "sr", rows: 120, assistantBytes: 1_500, seed: 5)
        let live = PerfStream.liveTranscript(rows)
        let tool = "workspace_read"
        let id = "chat_stream_short_rows"
        let first = try PerfFixtures.stateJSON(sessionId: id, messages: live, extra: PerfStream.liveFields(activeTool: tool))
        let (frames, _) = try PerfStream.frames(sessionId: id, transcript: live, count: 240, seed: 99, activeTool: tool)
        let harness = try PerfHarness(initial: first)
        defer { harness.close() }
        await harness.settle()
        PerfScrollCache.scrollView = nil
        for _ in 0..<5 { await harness.frame() }

        // The reader leaves the tail by 3,000 pt, further than the live turn grows tall.
        harness.sendWheel()
        let start = try XCTUnwrap(harness.scrollSnapshot())
        harness.setClipTop(start.clipTop - 3_000)
        for _ in 0..<10 { await harness.frame() }

        var blankFrames = 0
        var last = start
        for frame in frames {
            await harness.deliver(frame.text)
            await harness.frame()
            guard let snap = harness.scrollSnapshot() else { continue }
            last = snap
            if snap.isBlank { blankFrames += 1 }
        }
        XCTAssertEqual(
            blankFrames, 0,
            "clipTop=\(Int(last.clipTop)) visible=\(Int(last.visibleHeight)) document=\(Int(last.documentHeight)) "
                + "rows=\(last.rows.sorted { $0.top < $1.top }.map { "\(Int($0.top))-\(Int($0.bottom))" })"
        )
    }
}

/// Answers every request on a local port with one page of older messages.
private final class OlderPageServer: Sendable {
    let listener: NWListener
    let baseURL: String

    init(page: [[String: Any]]) async throws {
        let result: [String: Any] = ["success": true, "messages": page, "olderAvailable": false]
        let body = try JSONSerialization.data(withJSONObject: ["result": result])
        let head = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
        let answer = Data(head.utf8) + body
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
        let listener = try NWListener(using: parameters)
        listener.newConnectionHandler = { connection in
            connection.start(queue: .global())
            connection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { _, _, _, _ in
                connection.send(content: answer, completion: .contentProcessed { _ in connection.cancel() })
            }
        }
        listener.start(queue: .global())
        while listener.state != .ready { try await Task.sleep(for: .milliseconds(5)) }
        self.listener = listener
        baseURL = "http://127.0.0.1:\(listener.port?.rawValue ?? 0)"
    }
}
