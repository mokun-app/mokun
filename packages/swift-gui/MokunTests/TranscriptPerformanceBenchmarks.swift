import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Opt-in transcript benchmarks against the real `ContentView`, rendered offscreen.
/// Every test skips unless the runner gets `MOKUN_PERF=1` (from xcodebuild:
/// `TEST_RUNNER_MOKUN_PERF=1`). Results print as a table and, with
/// `MOKUN_PERF_OUT=<file.json>`, are written as JSON. `MOKUN_PERF_ATTACH_WAIT=<s>`
/// pauses before the streaming scenario so Instruments can attach; `MOKUN_PERF_ACTIVE_TOOL=1`
/// streams with a running tool (the live answer row renders only then); `MOKUN_PERF_REPS` and
/// `MOKUN_PERF_FRAMES` size the runs.
/// Frames enter through `handleWebSocketMessage` from a background task, so decoding
/// stays off the main thread exactly as in the app; main-thread CPU is what the GUI pays.
@MainActor
final class TranscriptPerformanceBenchmarks: XCTestCase {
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

    private var repetitions: Int { Int(env["MOKUN_PERF_REPS"] ?? "") ?? 7 }
    private var streamFrameCount: Int { Int(env["MOKUN_PERF_FRAMES"] ?? "") ?? 400 }

    private func record(_ key: String, _ value: [String: Any]) {
        Self.report[key] = value
        print("PERF \(key) \(value.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: " "))")
    }

    // MARK: - 3. Apply-only (no views)

    func testApplyOnlyCost() async throws {
        let api = MokunAPIService.shared
        let rows = PerfShape.manyRows120x600KB.messages(prefix: "apply", seed: 1)
        let state = try PerfFixtures.stateJSON(sessionId: "apply_a", messages: rows, extra: PerfStream.liveFields())
        let fullText = PerfFixtures.envelope("state", state)
        let patches: [(String, [String: Any])] = [
            ("append", ["streamingTextAppend": "Beds are watered every second day. "]),
            ("appendLive", ["streamingTextAppend": "x", "liveTurnDelta": [
                "turnId": "turn_live", "upsertSteps": [PerfFixtures.step(id: "s1", title: "Read a.md")]
            ] as [String: Any]]),
            ("messagesDelta", ["messagesDelta": ["upsert": [PerfFixtures.toolMessage(id: "t1", order: 500)]]])
        ]
        let decoded = try JSONDecoder().decode(PerfStateEnvelope.self, from: Data(fullText.utf8)).data
        api.currentState = decoded

        var result: [String: Any] = ["fullFrameBytes": fullText.utf8.count]
        let decodeCost = (0..<repetitions).map { _ in
            PerfClock.measure { _ = try? JSONDecoder().decode(PerfStateEnvelope.self, from: Data(fullText.utf8)) }.cpu
        }
        result["fullDecodeOffMainCpuMs"] = PerfStats(decodeCost).json
        for (name, patch) in patches {
            let prepared = AgentStatePatchPlane.predecoded(patch)
            let inPlace = (0..<200).map { _ in PerfClock.measure { api.applyPatchInPlace(prepared) }.cpu }
            let service = (0..<200).map { _ in PerfClock.measure { api.applyStatePatch(prepared) }.cpu }
            let predecode = (0..<200).map { _ in PerfClock.measure { _ = AgentStatePatchPlane.predecoded(patch) }.cpu }
            result["\(name).applyPatchInPlaceMs"] = PerfStats(inPlace).json
            result["\(name).applyStatePatchMs"] = PerfStats(service).json
            result["\(name).predecodeOffMainMs"] = PerfStats(predecode).json
        }
        let sameSession = await timeMainApply(of: decoded, repeats: repetitions)
        result["fullApplySameSessionMainCpuMs"] = PerfStats(sameSession).json
        var newSession: [Double] = []
        for rep in 0..<repetitions {
            var other = try PerfFixtures.stateJSON(sessionId: "apply_b\(rep)", messages: rows)
            other["generating"] = false
            let state = try JSONDecoder().decode(PerfStateEnvelope.self, from: Data(PerfFixtures.envelope("state", other).utf8)).data
            newSession += await timeMainApply(of: state, repeats: 1)
        }
        result["fullApplyNewSessionMainCpuMs"] = PerfStats(newSession).json
        record("apply_only_120msg", result)
    }

    private func timeMainApply(of state: AgentState, repeats: Int) async -> [Double] {
        let api = MokunAPIService.shared
        var costs: [Double] = []
        for _ in 0..<repeats {
            let cost = await PerfClock.measureAsync {
                api.applyFullState(state)
                await Task { @MainActor in }.value
            }
            costs.append(cost.cpu)
        }
        return costs
    }

    // MARK: - 5. Large state frames

    /// One `state` frame of 1 / 8 / 32 MB per chat switch, ascending so each size's memory peak is its own.
    /// The socket is bypassed: `decode` is the off-main parse alone, `apply` the main-actor
    /// `applyFullState` without a view tree, `visible` / `settled` the chat switch in the offscreen window
    /// (`deliver` → first transcript text → quiet tree) and `peak` the process memory growth across it.
    func testLargeStateFrameCost() async throws {
        let first = try PerfFixtures.stateJSON(sessionId: "large_0", messages: PerfShape.single1_5MB.messages(prefix: "l0", seed: 1))
        let frameA = PerfFixtures.envelope("state", first)
        let sizes = [1, 8, 32]
        let frames = try sizes.map { try Self.largeStateFrame(sessionId: "large_\($0)", megabytes: $0) }
        var results: [Int: [String: Any]] = [:]
        for (megabytes, frame) in zip(sizes, frames) {
            let decode = await Task.detached {
                (0..<3).map { _ in
                    PerfClock.measure { _ = try? JSONDecoder().decode(PerfStateEnvelope.self, from: Data(frame.utf8)) }.cpu
                }
            }.value
            let state = try JSONDecoder().decode(PerfStateEnvelope.self, from: Data(frame.utf8)).data
            let apply = await timeMainApply(of: state, repeats: 3)
            MokunAPIService.shared.currentState = nil
            results[megabytes] = [
                "frameBytes": frame.utf8.count, "decodeOffMainCpuMs": PerfStats(decode).json,
                "applyMainCpuMs": PerfStats(apply).json
            ]
        }
        let harness = try PerfHarness(initial: first)
        defer { harness.close() }
        await harness.settle()
        for (megabytes, frame) in zip(sizes, frames) {
            var samples: [PerfSwitchSample] = []
            var peaks: [Double] = []
            var footprints: [Double] = []
            for _ in 0..<3 {
                await harness.deliver(frameA)
                await harness.settle()
                let sampler = PerfMemorySampler()
                let before = PerfMemory.current()
                sampler.start()
                samples.append(await harness.measureSwitch(frame: frame, sessionId: "large_\(megabytes)"))
                let peak = sampler.stop()
                peaks.append(Double(Int64(peak.resident) - Int64(before.resident)) / 1_048_576)
                footprints.append(Double(Int64(peak.footprint) - Int64(before.footprint)) / 1_048_576)
            }
            var result = results[megabytes] ?? [:]
            result["visibleWallMs"] = PerfStats(samples.map(\.visibleWall)).json
            result["visibleMainCpuMs"] = PerfStats(samples.map(\.visibleCpu)).json
            result["settledWallMs"] = PerfStats(samples.map(\.settledWall)).json
            result["settledMainCpuMs"] = PerfStats(samples.map(\.settledCpu)).json
            result["processCpuMs"] = PerfStats(samples.map(\.processCpu)).json
            result["residentPeakGrowthMB"] = PerfStats(peaks).json
            result["footprintPeakGrowthMB"] = PerfStats(footprints).json
            record("large_state_\(megabytes)MB", result)
        }
    }

    /// `megabytes` of assistant text in ~1 MB rows (the runtime defers longer texts), each behind a short user row.
    private static func largeStateFrame(sessionId: String, megabytes: Int) throws -> String {
        var rng = PerfRandom(seed: UInt64(megabytes))
        var rows: [[String: Any]] = []
        for index in 0..<megabytes {
            rows.append(PerfFixtures.message(id: "\(sessionId)_q\(index)", order: 2 * index + 1, role: "user", text: PerfFixtures.sentence(&rng)))
            rows.append(PerfFixtures.message(
                id: "\(sessionId)_a\(index)", order: 2 * index + 2, role: "assistant",
                text: PerfFixtures.markdown(&rng, bytes: 1_000_000)
            ))
        }
        return PerfFixtures.envelope("state", try PerfFixtures.stateJSON(sessionId: sessionId, messages: rows))
    }

    // MARK: - 1. Chat switch / time to visible

    func testChatSwitchTimeToVisible() async throws {
        let first = try PerfFixtures.stateJSON(sessionId: "chat_a", messages: PerfShape.manyRows120x600KB.messages(prefix: "a", seed: 1))
        let harness = try PerfHarness(initial: first)
        defer { harness.close() }
        await harness.settle()
        let frameA = PerfFixtures.envelope("state", first)
        for shape in PerfShape.allCases {
            var samples: [PerfSwitchSample] = []
            for rep in 0..<repetitions {
                let id = "chat_\(shape.rawValue)_\(rep)"
                let state = try PerfFixtures.stateJSON(sessionId: id, messages: shape.messages(prefix: id, seed: UInt64(10 + rep)))
                let frame = PerfFixtures.envelope("state", state)
                samples.append(await harness.measureSwitch(frame: frame, sessionId: id))
                await harness.deliver(frameA)
                await harness.settle()
            }
            record("switch_\(shape.rawValue)", [
                "frameBytes": samples[0].frameBytes,
                "visibleWallMs": PerfStats(samples.map(\.visibleWall)).json,
                "visibleMainCpuMs": PerfStats(samples.map(\.visibleCpu)).json,
                "settledWallMs": PerfStats(samples.map(\.settledWall)).json,
                "settledMainCpuMs": PerfStats(samples.map(\.settledCpu)).json,
                "processCpuMs": PerfStats(samples.map(\.processCpu)).json,
                "visibleWallAllRuns": samples.map(\.visibleWall)
            ])
        }
    }

    // MARK: - 2. Streaming (and 4. body counts when Instruments / counters are attached)

    func testStreamingFrames() async throws {
        if let wait = Double(env["MOKUN_PERF_ATTACH_WAIT"] ?? ""), wait > 0 {
            try await Task.sleep(for: .seconds(wait))
        }
        let rows = PerfShape.manyRows120x600KB.messages(prefix: "s", seed: 1)
        let live = PerfStream.liveTranscript(rows)
        let tool = env["MOKUN_PERF_ACTIVE_TOOL"] == "1" ? "workspace_read" : nil
        let first = try PerfFixtures.stateJSON(sessionId: "chat_stream", messages: live, extra: PerfStream.liveFields(activeTool: tool))
        let (frames, streamed) = try PerfStream.frames(
            sessionId: "chat_stream", transcript: live, count: streamFrameCount, seed: 99, activeTool: tool
        )
        let harness = try PerfHarness(initial: first)
        defer { harness.close() }
        await harness.settle()
        var idle: [Double] = []
        for _ in 0..<40 { idle.append(await PerfClock.measureAsync { await harness.flush() }.cpu) }
        var byKind: [PerfFrameKind: [Double]] = [:]
        let wallStart = PerfClock.wall()
        let cpuStart = PerfClock.threadCPU()
        let processStart = PerfClock.processCPU()
        for frame in frames {
            let cost = await PerfClock.measureAsync {
                await harness.deliver(frame.text)
                await harness.flush()
            }
            byKind[frame.kind, default: []].append(cost.cpu)
        }
        let totals: [String: Any] = [
            "frames": frames.count,
            "wallMs": PerfClock.wall() - wallStart,
            "mainCpuMs": PerfClock.threadCPU() - cpuStart,
            "processCpuMs": PerfClock.processCPU() - processStart
        ]
        var perKind: [String: Any] = [:]
        for kind in PerfFrameKind.allCases { perKind[kind.rawValue] = PerfStats(byKind[kind] ?? []).json }
        let extras: [String: Any] = ["perFrameMainCpuMs": perKind, "idleFlushMainCpuMs": PerfStats(idle).json]
        record(tool == nil ? "streaming" : "streaming_active_tool", totals.merging(extras) { $1 })
        let shown = harness.api.currentState?.streamingText ?? ""
        XCTAssertEqual(shown.count, streamed.count, "every streamed chunk must have been applied")
    }

    // MARK: Build and switch cost

    /// Wall time of one full timeline build, tool index and block revision index off the harness.
    func testTimelineBuildCostByTranscriptLength() throws {
        for rows in [120, 300, 600] {
            let wire = PerfFixtures.transcript(prefix: "cost\(rows)", rows: rows, assistantBytes: 3_000, seed: 7)
            let data = try JSONSerialization.data(withJSONObject: wire)
            let messages = try JSONDecoder().decode([StoreMessage].self, from: data)
            var build: [Double] = [], toolIndex: [Double] = [], revisions: [Double] = []
            for _ in 0..<max(repetitions, 5) {
                var blocks: [ChatTimelineItem] = []
                build.append(PerfClock.measure {
                    blocks = ChatTimelineBuilder(mode: .chat, workspaceRoot: "", sessionId: "cost").build(messages: messages)
                }.wall)
                toolIndex.append(PerfClock.measure { _ = ChatToolMessageIndex.build(from: messages) }.wall)
                revisions.append(PerfClock.measure { _ = ChatBlockRevisionIndex.build(from: blocks) }.wall)
            }
            record("buildCost_\(rows)", [
                "builderMs": PerfStats(build).json, "toolIndexMs": PerfStats(toolIndex).json,
                "revisionIndexMs": PerfStats(revisions).json
            ])
        }
    }

    /// Returning to a chat the cache holds: optimistic paint, then the settling frame with the same rows.
    func testSettledSwitchBackToACachedChat() async throws {
        let harness = try PerfHarness.scrollFixture()
        defer { harness.close() }
        await harness.settle()
        var visible: [Double] = [], settled: [Double] = [], epochMoves: [Double] = []
        for rep in 0..<repetitions {
            let target = try await harness.open(.manyRows120x600KB, rep: rep)
            await harness.settle()
            _ = try await harness.open(.manyRows120x600KB, rep: rep + 100)
            await harness.settle()
            let wire = PerfShape.manyRows120x600KB.messages(prefix: target, seed: UInt64(30 + rep))
            let frame = PerfFixtures.envelope("state", try PerfFixtures.stateJSON(sessionId: target, messages: wire))
            harness.api.beginOptimisticSwitch(to: target)
            harness.api.paintOptimisticSwitch(to: target)
            await harness.settle()
            let epoch = harness.api.historyEpoch
            let sample = await harness.measureSwitch(frame: frame, sessionId: target)
            visible.append(sample.visibleWall); settled.append(sample.settledWall)
            epochMoves.append(Double(harness.api.historyEpoch - epoch))
        }
        record("settledSwitchBack", [
            "visibleWallMs": PerfStats(visible).json, "settledWallMs": PerfStats(settled).json,
            "epochMovesAtSettle": PerfStats(epochMoves).json
        ])
    }
}
