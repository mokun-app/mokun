import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Mirrors the private envelope `handleWebSocketMessage` decodes for full `state` frames.
struct PerfStateEnvelope: Decodable {
    let data: AgentState
}

struct PerfCost {
    var wall = 0.0
    var cpu = 0.0
}

/// Wall and CPU clocks in milliseconds. `cpu` is the calling thread's CPU time, so
/// call these from the main thread to price what the GUI thread pays.
enum PerfClock {
    static func wall() -> Double { Double(clock_gettime_nsec_np(CLOCK_UPTIME_RAW)) / 1e6 }
    static func threadCPU() -> Double { Double(clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID)) / 1e6 }
    static func processCPU() -> Double { Double(clock_gettime_nsec_np(CLOCK_PROCESS_CPUTIME_ID)) / 1e6 }

    static func measure(_ body: () -> Void) -> PerfCost {
        let (wall0, cpu0) = (wall(), threadCPU())
        body()
        return PerfCost(wall: wall() - wall0, cpu: threadCPU() - cpu0)
    }

    @MainActor
    static func measureAsync(_ body: @MainActor () async -> Void) async -> PerfCost {
        let (wall0, cpu0) = (wall(), threadCPU())
        await body()
        return PerfCost(wall: wall() - wall0, cpu: threadCPU() - cpu0)
    }
}

struct PerfStats {
    let values: [Double]
    init(_ values: [Double]) { self.values = values.sorted() }

    func percentile(_ fraction: Double) -> Double {
        guard !values.isEmpty else { return 0 }
        let rank = Int((fraction * Double(values.count)).rounded(.up)) - 1
        return values[max(0, min(values.count - 1, rank))]
    }

    var json: [String: Any] {
        let mean = values.isEmpty ? 0 : values.reduce(0, +) / Double(values.count)
        return [
            "n": values.count, "median": rounded(percentile(0.5)), "p90": rounded(percentile(0.9)),
            "mean": rounded(mean), "max": rounded(values.last ?? 0)
        ]
    }

    private func rounded(_ value: Double) -> Double { (value * 1000).rounded() / 1000 }
}

struct PerfSwitchSample {
    var frameBytes = 0
    /// Frame delivery to the first transcript text on screen.
    var visibleWall = 0.0
    var visibleCpu = 0.0
    /// Frame delivery to the last change of the hosted view tree.
    var settledWall = 0.0
    var settledCpu = 0.0
    var processCpu = 0.0
}

/// What a chat looks like in the AppKit tree under the hosting view; it changes while rows mount.
struct PerfTreeSignature: Equatable {
    var views = 0
    var textViews = 0
    var textLength = 0
}

/// Real `ContentView` with the app's environment, in an offscreen titled window.
@MainActor
final class PerfHarness {
    let api = MokunAPIService.shared
    let appState: MokunAppState
    let window: NSWindow
    let host: NSHostingView<AnyView>

    /// Layout-relevant preferences, pinned for reads only (argument domain) so a run neither
    /// depends on nor rewrites the developer's own app preferences.
    static let pinnedDefaults: [String: Any] = [
        "designTab": false, "surfaceMode": "chat", "inspectorMode": "shown", "sidebarMode": "auto",
        "bottomTerminalVisible": false
    ]

    init(initial: [String: Any]) throws {
        UserDefaults.standard.setVolatileDomain(Self.pinnedDefaults, forName: UserDefaults.argumentDomain)
        appState = MokunAppState()
        let settings = Data(#"{"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,"requestTimeoutMs":60000,"maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,"maxImageSizeMb":8,"defaultModel":"local","docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,"cavemanLevel":"off","toonOutput":"off","toonDelimiter":",","sessionAutoSave":true,"sessionPath":"","maxContextMessages":80,"skillsEnabled":true}"#.utf8)
        api.cachedSettings = try JSONDecoder().decode(AppSettings.self, from: settings)
        let state = try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: initial))
        api.currentState = state
        api.cachedSessions = PerfFixtures.sessionRows(count: 30)
        api.cachedSessionsWorkspaceRoot = state.workspaceRoot
        api.cachedSessionsListUpdateCount = api.sessionListUpdateCount
        api.isConnected = true
        api.refreshHistoryIsolationFromCurrentState(force: true)

        let root = ContentView()
            .environment(appState)
            .environment(api)
            .environment(RuntimeManager())
            .environment(RecentProjectsStore())
            .environment(AgentsBackgroundModel())
            .environment(LoginItemModel())
            .environment(OverviewDisclosureStore())
            .environment(ChatProjectStore())
            .environment(WorkspaceEditorStore())
            .environment(WorkspaceExplorerStore())
            .environment(ChatCanvasStore())
            .environment(DesignViewerFocus())
            .environment(BrowserPaneStore())
            .environment(ComposerReferenceInbox())
            .environment(GitStripStore())
            .environment(ChangesReviewStore())
            .environment(WorkspaceChangesModel())
            .environment(ChatFilesStore())
            .environment(McpProjectTrustViewModel())
            .environment(\.chatFontSize, ChatTextSize.defaultPoints)
            .frame(width: 1400, height: 900)
        host = NSHostingView(rootView: AnyView(root))
        host.frame = NSRect(x: 0, y: 0, width: 1400, height: 900)
        window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.contentView = host
        window.orderFrontRegardless()
    }

    func close() {
        window.orderOut(nil)
        window.contentView = nil
        api.currentState = nil
        api.pendingSwitchSessionId = nil
        UserDefaults.standard.removeVolatileDomain(forName: UserDefaults.argumentDomain)
    }

    /// The production entry for a wire frame. Decoding runs off the main thread, as in the app.
    func deliver(_ text: String) async {
        let api = self.api
        await Task.detached { api.handleWebSocketMessage(text) }.value
    }

    /// One short sleep (the main run loop and the main-actor queue run while it suspends,
    /// where SwiftUI schedules its update; a nested `RunLoop.run` inside a main-actor job
    /// starves that queue), then a forced layout and display.
    func flush() async {
        try? await Task.sleep(for: .milliseconds(1))
        host.layoutSubtreeIfNeeded()
        host.displayIfNeeded()
    }

    /// The transcript's scroll view: the one whose document holds mounted row anchor probes.
    func transcriptScrollView() -> NSScrollView? {
        func holdsRowProbe(_ view: NSView) -> Bool {
            view is ChatRowAnchorProbe.ProbeView || view.subviews.contains(where: holdsRowProbe)
        }
        func find(_ view: NSView) -> NSScrollView? {
            if let scrollView = view as? NSScrollView, let document = scrollView.documentView, holdsRowProbe(document) {
                return scrollView
            }
            return view.subviews.lazy.compactMap(find).first
        }
        return find(host)
    }

    func signature() -> PerfTreeSignature {
        var result = PerfTreeSignature()
        func walk(_ view: NSView) {
            result.views += 1
            if let text = view as? NSTextView {
                result.textViews += 1
                result.textLength += text.textStorage?.length ?? 0
            }
            view.subviews.forEach(walk)
        }
        walk(host)
        return result
    }

    /// Returns once transcript text shows and the view tree has not changed for `quiet` ms.
    func settle(quiet: Double = 400, timeout: Double = 30_000) async {
        var previous = signature()
        var changedAt = PerfClock.wall()
        let began = changedAt
        while PerfClock.wall() - began < timeout, previous.textLength == 0 || PerfClock.wall() - changedAt < quiet {
            await flush()
            let current = signature()
            if current != previous { (previous, changedAt) = (current, PerfClock.wall()) }
        }
    }

    /// Delivers `frame` and times it until transcript text shows and the visible tree stops changing. The time spent
    /// walking the tree is subtracted.
    func measureSwitch(frame: String, sessionId: String, quiet: Double = 250, timeout: Double = 60_000) async -> PerfSwitchSample {
        var sample = PerfSwitchSample(frameBytes: frame.utf8.count)
        var previous = signature()
        var probeWall = 0.0
        var probeCPU = 0.0
        let (wall0, cpu0, process0) = (PerfClock.wall(), PerfClock.threadCPU(), PerfClock.processCPU())
        await deliver(frame)
        var changedAt = PerfClock.wall()
        while PerfClock.wall() - wall0 < timeout, sample.visibleWall == 0 || PerfClock.wall() - changedAt < quiet {
            await flush()
            let probe = (PerfClock.wall(), PerfClock.threadCPU())
            let current = signature()
            probeWall += PerfClock.wall() - probe.0
            probeCPU += PerfClock.threadCPU() - probe.1
            guard current != previous else { continue }
            previous = current
            changedAt = PerfClock.wall()
            let (wall, cpu) = (changedAt - wall0 - probeWall, PerfClock.threadCPU() - cpu0 - probeCPU)
            if sample.visibleWall == 0, current.textLength > 0 { (sample.visibleWall, sample.visibleCpu) = (wall, cpu) }
            (sample.settledWall, sample.settledCpu) = (wall, cpu)
            sample.processCpu = PerfClock.processCPU() - process0
        }
        return sample
    }
}

enum PerfMemory {
    struct Reading {
        var resident: UInt64 = 0
        var footprint: UInt64 = 0
    }

    static func current() -> Reading {
        var usage = rusage_info_current()
        let status = withUnsafeMutablePointer(to: &usage) {
            $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) {
                proc_pid_rusage(getpid(), RUSAGE_INFO_CURRENT, $0)
            }
        }
        guard status == 0 else { return Reading() }
        return Reading(resident: usage.ri_resident_size, footprint: usage.ri_phys_footprint)
    }
}

/// Samples process memory every millisecond on its own thread; the peak of a window is not
/// visible from before/after readings alone.
final class PerfMemorySampler: @unchecked Sendable {
    private let lock = NSLock()
    private var peak = PerfMemory.Reading()
    private var running = false

    func start() {
        lock.withLock { running = true; peak = PerfMemory.current() }
        Thread.detachNewThread { [self] in
            while lock.withLock({ running }) {
                let reading = PerfMemory.current()
                lock.withLock {
                    peak.resident = max(peak.resident, reading.resident)
                    peak.footprint = max(peak.footprint, reading.footprint)
                }
                usleep(1000)
            }
        }
    }

    func stop() -> PerfMemory.Reading {
        lock.withLock { running = false; return peak }
    }
}
