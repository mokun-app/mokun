import Foundation
import Observation

/// A page that holds unsaved work (the agent editor, a design's Edit / Fine-tune) registers here; the sidebar
/// and the tab switch ask before they leave it. The page shows the question and answers `confirm()` or `cancel()`.
@MainActor
@Observable
final class NavigationGuard {
    /// Whether leaving now would lose work; set by the page while it is on screen.
    var hasUnsavedWork: (() -> Bool)?
    /// Drops the work (closes the editor) once the person agreed to lose it.
    var discard: (() -> Void)?
    /// The move that waits for the person's answer.
    private(set) var pending: (() -> Void)?
    /// Who registered last: a page only ever withdraws its own registration.
    private weak var owner: AnyObject?

    var isAsking: Bool { pending != nil }

    /// True when the move may go on. Otherwise `replay` is parked and the page asks; `confirm()` runs it.
    func proceed(or replay: @escaping () -> Void) -> Bool {
        guard hasUnsavedWork?() == true else { return true }
        pending = replay
        return false
    }

    /// Runs `move` now, or after the person agreed to lose the unsaved work.
    func run(_ move: @escaping () -> Void) {
        if proceed(or: move) { move() }
    }

    func confirm() {
        guard let move = pending else { return }
        pending = nil
        discard?()
        move()
    }

    func cancel() {
        pending = nil
    }

    func register(owner: AnyObject? = nil, hasUnsavedWork: @escaping () -> Bool, discard: @escaping () -> Void) {
        self.owner = owner
        self.hasUnsavedWork = hasUnsavedWork
        self.discard = discard
    }

    /// With an `owner`, only that page's own registration goes; a later page's stays.
    func unregister(owner: AnyObject? = nil) {
        if let owner, self.owner !== owner { return }
        hasUnsavedWork = nil
        discard = nil
        pending = nil
    }
}
