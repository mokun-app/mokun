import AppKit
import SwiftUI

/// A drag inside the window that follows the pointer — reordering rows, moving a row onto another — without a
/// system drag session. Targets report their frames; the model names the one under the pointer that takes the
/// held value. Frames and points are the window's (`.global`).
@MainActor
@Observable
final class PointerDragModel<Value: Hashable, Target: Hashable> {
    private(set) var held: Value?
    /// The target under the pointer that takes the held value.
    private(set) var target: Target?
    /// The pointer's distance from where the press began.
    private(set) var travel: CGSize = .zero
    private var frames: [Target: CGRect] = [:]

    func place(_ target: Target, frame: CGRect) {
        if frames[target] != frame { frames[target] = frame }
    }

    func forget(_ target: Target) {
        if frames[target] != nil { frames[target] = nil }
    }

    func frame(of target: Target) -> CGRect? {
        frames[target]
    }

    func hold(_ value: Value) {
        held = value
        target = nil
        travel = .zero
    }

    /// The pointer moved to `point` while `value` is held. `accepts` gets the target under it (or the nearest
    /// within `reach`) and the pointer's place inside that target.
    func move(_ value: Value, to point: CGPoint, travel: CGSize, reach: CGFloat = 0, accepts: (Target, CGPoint) -> Bool) {
        if held != value { hold(value) }
        if self.travel != travel { self.travel = travel }
        let hit = Self.target(at: point, in: frames, reach: reach)
        let next = hit.flatMap { hit in
            accepts(hit.target, CGPoint(x: point.x - hit.frame.minX, y: point.y - hit.frame.minY)) ? hit.target : nil
        }
        if target != next { target = next }
    }

    /// The pointer was released: what was held and where it lands, nil when no target takes it.
    func drop() -> (value: Value, target: Target)? {
        let landed = held.flatMap { value in target.map { (value: value, target: $0) } }
        cancel()
        return landed
    }

    func cancel() {
        held = nil
        target = nil
        travel = .zero
    }

    /// The frame under `point`, or the nearest one within `reach` of it; of two that hold it, the smaller.
    nonisolated static func target(at point: CGPoint, in frames: [Target: CGRect], reach: CGFloat) -> (target: Target, frame: CGRect)? {
        func distance(_ frame: CGRect) -> CGFloat {
            max(frame.minX - point.x, point.x - frame.maxX, frame.minY - point.y, point.y - frame.maxY, 0)
        }
        let nearest = frames
            .map { (target: $0.key, frame: $0.value, distance: distance($0.value)) }
            .min { ($0.distance, $0.frame.width * $0.frame.height, $0.frame.minY) < ($1.distance, $1.frame.width * $1.frame.height, $1.frame.minY) }
        guard let nearest, nearest.distance <= reach else { return nil }
        return (nearest.target, nearest.frame)
    }
}

/// What a held view does while the pointer moves; the closures are the ones of its latest render.
@MainActor
final class PointerDragHandler {
    var isEnabled = true
    /// The pointer's place in the window and its distance from the press.
    var onMove: (CGPoint, CGSize) -> Void = { _, _ in }
    var onDrop: () -> Void = {}
    var onCancel: () -> Void = {}
}

/// Follows a press on a drag source from the window's own mouse events. A SwiftUI `DragGesture` can be cancelled
/// without `onEnded` (a release right behind the last move does it), which leaves the row held for good; the
/// event stream has no such end: every press is followed by its release.
@MainActor
final class PointerDragTracker {
    static let shared = PointerDragTracker()

    /// How far a press travels before it moves the row instead of clicking it.
    static let threshold: CGFloat = 5

    /// What becomes of the event for the views below.
    enum Verdict {
        case pass
        /// It reaches them outside the window: the button under the press lets go without a click.
        case outside
        case swallow
    }

    private enum Phase { case pressed, dragging, cancelled }

    private struct Press {
        let handler: PointerDragHandler
        let start: CGPoint
        /// The window's content, whose top left corner is the origin of SwiftUI's `.global`.
        let content: NSView
        /// Scrolls along when the pointer is held past its edge.
        weak var document: NSView?
        var last: NSEvent
        var phase = Phase.pressed
    }

    private var press: Press?
    private var monitor: Any?
    private var ticker: Task<Void, Never>?
    /// True while the tracker asks the window which source is under the pointer: sources take no event otherwise.
    fileprivate private(set) var isLocating = false

    func start() {
        guard monitor == nil else { return }
        monitor = NSEvent.addLocalMonitorForEvents(
            matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp, .mouseMoved, .keyDown]
        ) { event in
            switch MainActor.assumeIsolated({ PointerDragTracker.shared.handle(event) }) {
            case .pass: event
            case .outside: Self.movedOutside(event)
            case .swallow: nil
            }
        }
    }

    func handle(_ event: NSEvent) -> Verdict {
        switch event.type {
        case .leftMouseDown:
            cancel()
            press = event.modifierFlags.contains(.control) ? nil : press(for: event)
            return .pass
        case .leftMouseDragged:
            return follow(event)
        case .leftMouseUp:
            let verdict = follow(event)
            let isDrop = press?.phase == .dragging
            let handler = press?.handler
            end()
            if isDrop { handler?.onDrop() }
            return verdict
        case .mouseMoved:
            // The release went to a system panel. Read from the ordered events only: the button's live state is up
            // while the release that lands the row still waits in the queue.
            if press != nil {
                cancel()
                end()
            }
            return .pass
        case .keyDown:
            guard press?.phase == .dragging, event.keyCode == Self.escapeKey else { return .pass }
            cancel()
            return .swallow
        default:
            return .pass
        }
    }

    private static let escapeKey: UInt16 = 53

    private func press(for event: NSEvent) -> Press? {
        guard let window = event.window, let content = window.contentView, let frame = content.superview else { return nil }
        isLocating = true
        defer { isLocating = false }
        guard let source = frame.hitTest(frame.convert(event.locationInWindow, from: nil)) as? PointerDragSensor.SourceView,
              source.handler.isEnabled else { return nil }
        return Press(
            handler: source.handler, start: event.locationInWindow, content: content,
            document: source.enclosingScrollView?.documentView, last: event
        )
    }

    private func follow(_ event: NSEvent) -> Verdict {
        guard var current = press else { return .pass }
        current.last = event
        if current.phase == .pressed {
            let point = event.locationInWindow
            guard hypot(point.x - current.start.x, point.y - current.start.y) >= Self.threshold else { return .pass }
            current.phase = .dragging
            startTicking()
        }
        press = current
        if current.phase == .dragging { report(current) }
        return .outside
    }

    private func report(_ press: Press) {
        let now = press.last.locationInWindow
        let point = press.content.convert(now, from: nil)
        press.handler.onMove(
            press.content.isFlipped ? point : CGPoint(x: point.x, y: press.content.bounds.height - point.y),
            CGSize(width: now.x - press.start.x, height: press.start.y - now.y)
        )
    }

    /// The held value stays where it is. The press lives on until its release, so that one is no click either.
    private func cancel() {
        guard press?.phase == .dragging else { return }
        press?.phase = .cancelled
        ticker?.cancel()
        press?.handler.onCancel()
    }

    private func end() {
        press = nil
        ticker?.cancel()
        ticker = nil
    }

    /// While a row is held: scrolls the list under a pointer past its edge, which sends no event while it rests.
    private func startTicking() {
        ticker = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(16))
                guard !Task.isCancelled, let self, let press = self.press, press.phase == .dragging else { return }
                if press.document?.autoscroll(with: press.last) == true { self.report(press) }
            }
        }
    }

    nonisolated private static func movedOutside(_ event: NSEvent) -> NSEvent? {
        NSEvent.mouseEvent(
            with: event.type, location: CGPoint(x: -10_000, y: -10_000), modifierFlags: event.modifierFlags,
            timestamp: event.timestamp, windowNumber: event.windowNumber, context: nil,
            eventNumber: event.eventNumber, clickCount: event.clickCount, pressure: event.pressure
        )
    }
}

/// Marks a view as a drag source for `PointerDragTracker`. It takes no event itself: clicks, hover and menus stay
/// with the view below it.
struct PointerDragSensor: NSViewRepresentable {
    var isEnabled = true
    let onMove: (CGPoint, CGSize) -> Void
    let onDrop: () -> Void
    let onCancel: () -> Void

    func makeNSView(context: Context) -> SourceView {
        PointerDragTracker.shared.start()
        let view = SourceView()
        apply(to: view.handler)
        return view
    }

    func updateNSView(_ view: SourceView, context: Context) {
        apply(to: view.handler)
    }

    private func apply(to handler: PointerDragHandler) {
        handler.isEnabled = isEnabled
        handler.onMove = onMove
        handler.onDrop = onDrop
        handler.onCancel = onCancel
    }

    final class SourceView: NSView {
        let handler = PointerDragHandler()

        override func hitTest(_ point: NSPoint) -> NSView? {
            PointerDragTracker.shared.isLocating ? super.hitTest(point) : nil
        }
    }
}

extension View {
    /// The view can be held and dropped on a target of `model` that `accepts` it. Its buttons keep their click:
    /// a press that does not travel is theirs.
    func pointerDragSource<Value: Hashable, Target: Hashable>(
        _ value: Value,
        model: PointerDragModel<Value, Target>,
        isEnabled: Bool = true,
        accepts: @escaping (Target) -> Bool,
        onDrop: @escaping (Target) -> Void
    ) -> some View {
        opacity(model.held == value ? MokunOpacity.dimmed : 1)
            .overlay(PointerDragSensor(
                isEnabled: isEnabled,
                onMove: { point, travel in model.move(value, to: point, travel: travel) { target, _ in accepts(target) } },
                onDrop: { if let landed = model.drop() { onDrop(landed.target) } },
                onCancel: { model.cancel() }
            ))
    }

    /// The view takes what a source of `model` drops on it.
    func pointerDragTarget<Value: Hashable, Target: Hashable>(_ target: Target, model: PointerDragModel<Value, Target>) -> some View {
        onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { model.place(target, frame: $0) }
            .onDisappear { model.forget(target) }
    }
}
