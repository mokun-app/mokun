import AppKit
import MokunGUIKit
import SwiftUI
import XCTest
@testable import Mokun

/// The design's three steps: what each size says, and opt-in renders of both
/// (`TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`, light + dark, offscreen). Every line and name is invented.
@MainActor
final class DesignProgressStepsTests: XCTestCase {
    func testStepsBeforeTheRunningOneAreDone() {
        let progress = DesignStagePresentation(stage: .write, change: false)
        let states = DesignStagePresentation.Stage.allCases.map { progress.state(of: $0) }
        XCTAssertEqual(states, [.done, .running, .next])
    }

    func testAChangedPageIsNamedAsChanged() {
        let build = DesignStagePresentation(stage: .write, change: false)
        let change = DesignStagePresentation(stage: .write, change: true)
        XCTAssertEqual(build.runningName, String(localized: "Building the page"))
        XCTAssertEqual(change.runningName, String(localized: "Changing the page"))
    }

    func testTheStepIsReadOnlyWhileTheTurnRuns() throws {
        var state = try PreviewFixtures.decodeAgentState()
        state.liveTurnPresentation = LiveTurnPresentation(
            turnId: "t", steps: [], startedAt: 1, designStage: DesignStagePresentation(stage: .check, change: true))
        state.generating = true
        XCTAssertEqual(DesignGeneratingPhase(state: state).stage?.stage, .check)
        state.generating = false
        XCTAssertNil(DesignGeneratingPhase(state: state).stage)
    }

    func testRenderStagePanel() async throws {
        for (name, stage, change, line) in [
            ("1-prepare", DesignStagePresentation.Stage.prepare, false, "Reading the brief"),
            ("2-write", .write, true, "Writing the opening hours section of the kiln workshop page"),
            ("3-check", .check, false, "Checking the render")
        ] {
            let view = DesignGeneratingStage(
                caption: line, startedAt: Date().addingTimeInterval(-74), source: nil,
                progress: DesignStagePresentation(stage: stage, change: change))
            try await renderVisualSnapshot("stage-\(name)", size: CGSize(width: 760, height: 620), view)
        }
        let narrow = DesignGeneratingStage(
            caption: "Reading the brief", startedAt: Date(), source: nil,
            progress: DesignStagePresentation(stage: .prepare, change: false))
        try await renderVisualSnapshot("stage-4-narrow", size: CGSize(width: 340, height: 520), narrow)
    }

    func testRenderStrip() async throws {
        let view = VStack(alignment: .leading, spacing: 0) {
            ForEach(DesignStagePresentation.Stage.allCases, id: \.self) { stage in
                DesignProgressStrip(
                    progress: DesignStagePresentation(stage: stage, change: true),
                    startedAt: Date().addingTimeInterval(-205))
            }
        }
        try await renderVisualSnapshot("strip", size: CGSize(width: 520, height: 90), view)
    }
}

/// Writes `content` as a PNG in light and dark, offscreen; skips without `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`.
@MainActor
func renderVisualSnapshot(_ name: String, size: CGSize, _ content: some View) async throws {
    guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
        throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
    }
    let dir = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    for scheme in [ColorScheme.light, .dark] {
        let page = content
            .frame(width: size.width, height: size.height)
            .background(MokunTheme.windowBackground)
            .environment(\.colorScheme, scheme)
        let host = NSHostingView(rootView: page)
        host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
        host.frame = NSRect(origin: .zero, size: size)
        let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = host.appearance
        window.contentView = host
        try await Task.sleep(for: .milliseconds(500))
        host.layoutSubtreeIfNeeded()
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
        host.cacheDisplay(in: host.bounds, to: rep)
        try XCTUnwrap(rep.representation(using: .png, properties: [:]))
            .write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
        window.orderOut(nil)
    }
}
