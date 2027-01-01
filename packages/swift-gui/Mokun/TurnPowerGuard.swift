// Mokun/TurnPowerGuard.swift
// Keeps the Mac out of idle system sleep while any runtime has a task or a model download running, so neither
// a turn the phone started nor hours of downloading stall when the Mac falls asleep. The display may still sleep; a closed lid sleeps regardless.

import Foundation
import IOKit.pwr_mgt

/// What the guard asks of the holder after seeing the runtimes.
enum TurnPowerAction: Equatable {
    case acquire
    case release
}

/// One assertion while at least one turn runs; releases only after the pool has been quiet for `releaseGrace`,
/// so a turn ending and the next one starting does not churn assertions.
struct TurnPowerState: Equatable {
    /// @provenance design: how long every runtime must stay idle before the assertion is released.
    static let releaseGrace: TimeInterval = 15

    private(set) var holding = false
    /// What the last look at the runtimes found, without the grace.
    private(set) var busy = false
    private var lastBusy: Date?

    /// `busy`: some runtime has a task going or parked on an ask, or downloads a model. Returns the change to make, if any.
    mutating func observe(busy: Bool, now: Date) -> TurnPowerAction? {
        self.busy = busy
        if busy {
            lastBusy = now
            guard !holding else { return nil }
            holding = true
            return .acquire
        }
        guard holding, let lastBusy, now.timeIntervalSince(lastBusy) >= Self.releaseGrace else { return nil }
        holding = false
        self.lastBusy = nil
        return .release
    }

    /// App quit or the monitor stopping: let go at once.
    mutating func shutDown() -> TurnPowerAction? {
        defer { holding = false; busy = false; lastBusy = nil }
        return holding ? .release : nil
    }
}

/// The IOKit side behind a seam, so tests never create a real assertion.
@MainActor
protocol PowerAssertionHolder: AnyObject {
    func acquire(reason: String)
    func release()
}

@MainActor
final class IOKitPowerAssertionHolder: PowerAssertionHolder {
    private var assertionID = IOPMAssertionID(kIOPMNullAssertionID)

    func acquire(reason: String) {
        guard assertionID == IOPMAssertionID(kIOPMNullAssertionID) else { return }
        var id = IOPMAssertionID(kIOPMNullAssertionID)
        let result = IOPMAssertionCreateWithName(
            kIOPMAssertionTypePreventUserIdleSystemSleep as CFString,
            IOPMAssertionLevel(kIOPMAssertionLevelOn),
            reason as CFString,
            &id
        )
        if result == kIOReturnSuccess { assertionID = id }
    }

    func release() {
        guard assertionID != IOPMAssertionID(kIOPMNullAssertionID) else { return }
        IOPMAssertionRelease(assertionID)
        assertionID = IOPMAssertionID(kIOPMNullAssertionID)
    }
}

/// What the pooled runtimes said at one look.
struct RuntimeLook: Equatable {
    /// A task of someone's or a download is going: the Mac stays awake, the app stays without a window.
    var needsAwake = false
    /// What a quit ends, by name.
    var running: [RunningWork] = []

    static func + (lhs: RuntimeLook, rhs: RuntimeLook) -> RuntimeLook {
        RuntimeLook(needsAwake: lhs.needsAwake || rhs.needsAwake, running: lhs.running + rhs.running)
    }
}

/// Polls the pooled runtimes (`RuntimeBusyProbe`, the light activity read) and drives
/// `TurnPowerState`. Polled, because a phone's chat runs in a runtime the window is not attached to.
@MainActor
final class TurnPowerMonitor {
    /// @provenance design: how often the pool is asked while the app runs.
    static let pollInterval: Duration = .seconds(5)
    static let reason = String(localized: "Mokun is working on a task")

    private var state = TurnPowerState()
    private let holder: PowerAssertionHolder
    private var task: Task<Void, Never>?

    init(holder: PowerAssertionHolder = IOKitPowerAssertionHolder()) {
        self.holder = holder
    }

    var isHolding: Bool { state.holding }

    /// Some runtime had a task or a download going at the last look.
    var sawWork: Bool { state.busy }
    /// What ran at the last look.
    private(set) var running: [RunningWork] = []

    /// `look` asks every runtime what it is doing right now.
    func start(look: @escaping @MainActor () async -> RuntimeLook) {
        guard task == nil else { return }
        task = Task { [weak self] in
            while !Task.isCancelled {
                let seen = await look()
                guard !Task.isCancelled, let self else { return }
                self.running = seen.running
                self.apply(busy: seen.needsAwake, now: Date())
                try? await Task.sleep(for: Self.pollInterval)
            }
        }
    }

    func apply(busy: Bool, now: Date) {
        perform(state.observe(busy: busy, now: now))
    }

    func shutDown() {
        task?.cancel()
        task = nil
        perform(state.shutDown())
    }

    private func perform(_ action: TurnPowerAction?) {
        switch action {
        case .acquire: holder.acquire(reason: Self.reason)
        case .release: holder.release()
        case nil: break
        }
    }
}

extension RuntimeManager {
    /// Quitting now would end a task or a download, in whichever project it runs.
    var workUnderWay: Bool { turnPower.sawWork }
    /// What quitting now would end, by name.
    var runningWork: [RunningWork] { turnPower.running }
}
