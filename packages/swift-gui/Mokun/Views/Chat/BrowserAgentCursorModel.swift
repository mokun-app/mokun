import CoreGraphics
import Observation
import SwiftUI

/// The agent cursor's state: which intent plays, where the arrow rests, and when
/// it leaves. The page area's geometry and the runtime's `ageMs` drive it; it
/// never holds the agent back.
@MainActor
@Observable
final class BrowserAgentCursorModel {
    private(set) var intent: BrowserPaneAgentIntent?
    private(set) var target: BrowserAgentTarget?
    /// The arrow's tip, in the page area's points.
    private(set) var position: CGPoint = .zero
    private(set) var isVisible = false
    /// The arrow reached its target (the label's caret blinks from here).
    private(set) var hasArrived = false
    /// Bumps for each click ring; the ring view keys on it.
    private(set) var ringKey = 0
    private(set) var isPressed = false
    private(set) var isPaused = false
    private(set) var lastPlayed: Int?

    @ObservationIgnored private var glideEnd: ContinuousClock.Instant?
    @ObservationIgnored private var motion: Task<Void, Never>?
    @ObservationIgnored private var fade: Task<Void, Never>?

    /// Plays `intent` once; returns what became of it.
    @discardableResult
    func play(_ intent: BrowserPaneAgentIntent, geometry: BrowserAgentGeometry, reduceMotion: Bool) -> BrowserAgentPlayback.Decision {
        let decision = BrowserAgentPlayback.decide(lastPlayed: lastPlayed, intent: intent)
        guard decision == .play, let target = BrowserAgentPlayback.target(for: intent, geometry: geometry) else {
            return decision
        }
        lastPlayed = intent.seq
        motion?.cancel()
        fade?.cancel()
        let midGlide = glideEnd.map { $0 > .now } ?? false
        let distance = isVisible ? hypot(target.hotspot.x - position.x, target.hotspot.y - position.y) : 0
        let ms = BrowserAgentPlayback.animatedMs(
            distance: distance, ageMs: intent.ageMs, midGlide: midGlide, reduceMotion: reduceMotion)
        self.intent = intent
        self.target = target
        hasArrived = false
        isPressed = false
        withAnimation(MokunMotion.glide(milliseconds: ms)) {
            position = target.hotspot
            isVisible = true
        }
        glideEnd = .now + .milliseconds(ms)
        motion = Task { [weak self] in await self?.arrive(after: ms, reduceMotion: reduceMotion) }
        return .play
    }

    /// The user drives: the cursor stays where it is and does not leave.
    func setPaused(_ paused: Bool) {
        guard paused != isPaused else { return }
        isPaused = paused
        if paused {
            fade?.cancel()
        } else if isVisible {
            scheduleFade(after: BrowserAgentPlayback.idleFadeMs)
        }
    }

    /// The page area changed size: the same target, redrawn without a glide.
    func remap(geometry: BrowserAgentGeometry) {
        guard let intent, let target = BrowserAgentPlayback.target(for: intent, geometry: geometry) else { return }
        var transaction = Transaction()
        transaction.disablesAnimations = true
        withTransaction(transaction) {
            self.target = target
            position = hasArrived ? (target.dragEnd ?? target.hotspot) : target.hotspot
        }
    }

    /// A chat switch or an agent that stopped for good: nothing left to show.
    func reset() {
        motion?.cancel()
        fade?.cancel()
        glideEnd = nil
        lastPlayed = nil
        intent = nil
        target = nil
        isVisible = false
        hasArrived = false
        isPressed = false
        isPaused = false
    }

    private func arrive(after ms: Int, reduceMotion: Bool) async {
        if ms > 0 {
            try? await Task.sleep(for: .milliseconds(ms))
            guard !Task.isCancelled else { return }
        }
        hasArrived = true
        if let intent, intent.kind == .click || intent.kind == .select, !reduceMotion {
            ringKey += 1
            withAnimation(MokunMotion.quick) { isPressed = true }
            try? await Task.sleep(for: .milliseconds(120))
            guard !Task.isCancelled else { return }
            withAnimation(MokunMotion.quick) { isPressed = false }
        }
        if let end = target?.dragEnd, intent?.kind == .drag {
            let span = BrowserAgentPlayback.glideMs(distance: hypot(end.x - position.x, end.y - position.y))
            withAnimation(MokunMotion.glide(milliseconds: reduceMotion ? 0 : span)) { position = end }
        }
        if !isPaused { scheduleFade(after: BrowserAgentPlayback.idleFadeMs) }
    }

    private func scheduleFade(after ms: Int) {
        fade?.cancel()
        fade = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(ms))
            guard !Task.isCancelled, let self, !self.isPaused else { return }
            withAnimation(MokunMotion.cursorFade) { self.isVisible = false }
        }
    }
}
