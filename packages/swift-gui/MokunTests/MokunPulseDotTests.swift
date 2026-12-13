import AppKit
import SwiftUI
import XCTest
@testable import Mokun

@MainActor
final class MokunPulseDotTests: XCTestCase {
    func testDotStandsStillUnderReduceMotionOrWhenHeld() {
        XCTAssertTrue(MokunPulseDot.animates(pulsing: true, reduceMotion: false, holding: nil))
        XCTAssertFalse(MokunPulseDot.animates(pulsing: true, reduceMotion: true, holding: nil))
        XCTAssertFalse(MokunPulseDot.animates(pulsing: true, reduceMotion: false, holding: .softest))
        XCTAssertFalse(MokunPulseDot.animates(pulsing: false, reduceMotion: false, holding: nil))
    }

    func testOnlyRunningBreathes() {
        XCTAssertEqual(SessionRowStatusMark.dotStyle(for: .running), .breathing)
        XCTAssertEqual(SessionRowStatusMark.dotStyle(for: .needsApproval), .ripple)
        XCTAssertEqual(SessionRowStatusMark.dotStyle(for: .needsInput), .ripple)
        XCTAssertNil(SessionRowStatusMark.dotStyle(for: .idle))
        XCTAssertNil(SessionRowStatusMark.dotStyle(for: .failed("x")))
    }

    func testBreathLocksToTheSharedCycle() {
        let cycle = MokunMotion.restingBreathCycle
        let date = Date(timeIntervalSinceReferenceDate: cycle * 10 + 1)
        XCTAssertEqual(MokunMotion.restingBreathLockDelay(at: date), cycle - 1, accuracy: 0.0001)
    }
}

/// Opt-in renders of the working chat's dot (see `ChatSidebarSnapshotTests` for the switch).
@MainActor
final class MokunPulseDotSnapshotTests: XCTestCase {
    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func scenario() -> SidebarScenario {
        var scenario = SidebarScenario.threeProjects
        scenario.running = ["r1", "r2"]
        scenario.needsYou = ["c1"]
        scenario.unseen = ["g2"]
        return scenario
    }

    func testRenderSidebarAtBothEndsOfTheBreath() async throws {
        let dir = try outputDirectory()
        for (name, hold) in [("softest", MokunPulseDot.Breath.softest), ("fullest", .fullest)] {
            for scheme in [ColorScheme.light, .dark] {
                UserDefaults.standard.set(["garden", "report", "recipes"], forKey: MokunDefaultsKey.chatProjectExpanded)
                let world = try SidebarWorld(scheme: scheme, scenario: scenario(), breathHold: hold)
                try await world.write(to: dir, name: "chat-sidebar-breath-\(name)", scheme: scheme)
                world.close()
            }
        }
    }

    /// Before (the solid grey dot) and after (softest, fullest) at 4x.
    func testRenderBeforeAfterStrip() async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let strip = HStack(spacing: 24) {
                labelled("before", MokunPulseDot(tint: MokunTheme.inkMuted, pulsing: false))
                labelled("softest", MokunPulseDot(tint: MokunTheme.inkMuted, style: .breathing, holding: .softest))
                labelled("fullest", MokunPulseDot(tint: MokunTheme.inkMuted, style: .breathing, holding: .fullest))
            }
            .padding(20)
            .background(MokunTheme.sidebarBackground)
            .environment(\.colorScheme, scheme)
            let host = NSHostingView(rootView: AnyView(strip))
            host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
            host.frame = NSRect(origin: .zero, size: host.fittingSize)
            let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window.appearance = host.appearance
            window.contentView = host
            try await Task.sleep(for: .milliseconds(300))
            host.layoutSubtreeIfNeeded()
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
            try png.write(to: dir.appendingPathComponent("working-dot-before-after-\(scheme == .dark ? "dark" : "light").png"))
            window.orderOut(nil)
        }
    }

    private func labelled(_ title: String, _ dot: MokunPulseDot) -> some View {
        VStack(spacing: 6) {
            dot.scaleEffect(4).frame(width: 64, height: 64)
            Text(title).font(MokunType.chrome(MokunType.caption)).foregroundStyle(MokunTheme.inkSecondary)
        }
    }
}
