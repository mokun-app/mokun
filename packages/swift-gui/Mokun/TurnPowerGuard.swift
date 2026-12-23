// Mokun/TurnPowerGuard.swift
// Keeps the Mac out of idle system sleep while any runtime has a turn or a model download running, so neither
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
    private var lastBusy: Date?

    /// `busy`: some runtime has a chat generating or parked on an ask, or downloads a model. Returns the change to make, if any.
    mutating func observe(busy: Bool, now: Date) -> TurnPowerAction? {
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
        defer { holding = false; lastBusy = nil }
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

/// Polls the pooled runtimes (`RuntimeBusyProbe`, the same snapshot the pool asks before evicting) and drives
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

    /// `isBusy` answers whether any runtime has something running right now.
    func start(isBusy: @escaping @MainActor () async -> Bool) {
        guard task == nil else { return }
        task = Task { [weak self] in
            while !Task.isCancelled {
                let busy = await isBusy()
                guard !Task.isCancelled, let self else { return }
                self.apply(busy: busy, now: Date())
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
