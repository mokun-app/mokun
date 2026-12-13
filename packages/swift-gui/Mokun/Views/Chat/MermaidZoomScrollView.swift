// Chat/MermaidZoomScrollView.swift
// The pan / zoom surface for Mermaid diagrams and images. Zoom changes the content's
// real layout size (its frame), never a transform, so scroll extents stay exact and the
// content redraws crisply. All numbers come from `MermaidLayout`; this class owns events.

import AppKit
import MokunGUIKit
import SwiftUI

@MainActor
final class ZoomPanScrollView: NSScrollView {
    /// Space around content larger than the viewport. @provenance design — one text-scale step of air.
    static let inset: Double = 24

    /// Wheel delta to zoom exponent. @provenance design — a trackpad swipe of ~100 pt doubles the size;
    /// a mouse notch (lines, not points) moves 5 % per click.
    private static let preciseWheelZoom = 0.007
    private static let notchWheelZoom = 0.05

    var onScale: ((Double) -> Void)?
    /// Become first responder on entering a window — for a modal viewer, not an inline pane.
    var claimsFocusOnAppear = false
    private(set) var scale: Double = 1
    private let natural: MermaidSize
    private let content: NSView
    private let canvas = ZoomPanCanvas()
    /// The content tracks the viewport's fit until the user zooms.
    private var followsFit = true
    private var dragOrigin: NSPoint?
    private var dragStart: NSPoint = .zero

    /// `content` must not take mouse events (`hitTest` → nil): the surface owns them.
    init(content: NSView, natural: MermaidSize) {
        self.natural = natural
        self.content = content
        super.init(frame: .zero)
        drawsBackground = false
        hasVerticalScroller = true
        hasHorizontalScroller = true
        autohidesScrollers = true
        scrollerStyle = .overlay
        borderType = .noBorder
        documentView = canvas
        canvas.addSubview(content)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override var acceptsFirstResponder: Bool { true }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if claimsFocusOnAppear { window?.makeFirstResponder(self) }
    }

    override func layout() {
        super.layout()
        guard contentSize.width > 0, contentSize.height > 0 else { return }
        if followsFit {
            setScale(fitScale(), anchor: nil)
        } else {
            arrange()
        }
    }

    // MARK: - Zoom

    func fit() {
        followsFit = true
        setScale(fitScale(), anchor: nil)
    }

    func actualSize() { zoom(to: 1, anchor: nil) }

    func step(_ direction: Int) { zoom(to: MermaidLayout.steppedZoom(from: scale, direction: direction), anchor: nil) }

    /// A user zoom: the content stops following the viewport's fit.
    private func zoom(to target: Double, anchor: NSPoint?) {
        followsFit = false
        setScale(target, anchor: anchor)
    }

    /// Fitted ↔ actual size, anchored at the pointer.
    private func toggleFit(at anchor: NSPoint) {
        if followsFit {
            zoom(to: 1, anchor: anchor)
        } else {
            fit()
        }
    }

    private func fitScale() -> Double {
        let room = Double(Self.inset) * 2
        return MermaidLayout.viewerFit(
            natural: natural,
            available: MermaidSize(width: Double(contentSize.width) - room, height: Double(contentSize.height) - room)
        )
    }

    /// Zoom to `target`, keeping the content point under `anchor` (a viewport point; the
    /// centre when nil) where it is.
    private func setScale(_ target: Double, anchor: NSPoint?) {
        let next = MermaidLayout.clampZoom(target)
        let viewport = contentSize
        let focus = anchor ?? NSPoint(x: viewport.width / 2, y: viewport.height / 2)
        let before = (scale: scale, x: axis(natural.width, scale, viewport.width), y: axis(natural.height, scale, viewport.height))
        let origin = contentView.bounds.origin
        scale = next
        arrange()
        let after = (scale: next, x: axis(natural.width, next, viewport.width), y: axis(natural.height, next, viewport.height))
        let x = MermaidLayout.zoomedOffset(
            offset: origin.x, anchor: focus.x, natural: natural.width,
            old: (before.scale, before.x), new: (after.scale, after.x), viewport: viewport.width
        )
        let y = MermaidLayout.zoomedOffset(
            offset: origin.y, anchor: focus.y, natural: natural.height,
            old: (before.scale, before.y), new: (after.scale, after.y), viewport: viewport.height
        )
        contentView.scroll(to: NSPoint(x: x, y: y))
        reflectScrolledClipView(contentView)
        onScale?(scale)
    }

    private func axis(_ length: Double, _ scale: Double, _ viewport: CGFloat) -> MermaidAxisLayout {
        MermaidLayout.viewerAxis(drawing: length * scale, viewport: Double(viewport), inset: Self.inset)
    }

    /// Sizes the document and places the content for the current scale.
    private func arrange() {
        let viewport = contentSize
        let x = axis(natural.width, scale, viewport.width)
        let y = axis(natural.height, scale, viewport.height)
        canvas.frame = NSRect(x: 0, y: 0, width: x.documentLength, height: y.documentLength)
        content.frame = NSRect(x: x.origin, y: y.origin, width: natural.width * scale, height: natural.height * scale)
    }

    private func viewportPoint(of event: NSEvent) -> NSPoint {
        let inClip = contentView.convert(event.locationInWindow, from: nil)
        return NSPoint(x: inClip.x - contentView.bounds.origin.x, y: inClip.y - contentView.bounds.origin.y)
    }

    // MARK: - Events

    /// A mouse wheel (line deltas) or ⌘/⌃ + scroll zooms; a trackpad's two-finger scroll pans.
    override func scrollWheel(with event: NSEvent) {
        let modified = event.modifierFlags.contains(.command) || event.modifierFlags.contains(.control)
        guard modified || !event.hasPreciseScrollingDeltas else {
            super.scrollWheel(with: event)
            return
        }
        let rate = event.hasPreciseScrollingDeltas ? Self.preciseWheelZoom : Self.notchWheelZoom
        zoom(to: scale * exp(Double(event.scrollingDeltaY) * rate), anchor: viewportPoint(of: event))
    }

    override func magnify(with event: NSEvent) {
        zoom(to: scale * (1 + Double(event.magnification)), anchor: viewportPoint(of: event))
    }

    override func smartMagnify(with event: NSEvent) {
        toggleFit(at: viewportPoint(of: event))
    }

    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 {
            toggleFit(at: viewportPoint(of: event))
            return
        }
        dragOrigin = contentView.bounds.origin
        dragStart = event.locationInWindow
        if !isCursorPushed {
            NSCursor.closedHand.push()
            isCursorPushed = true
        }
    }

    private var isCursorPushed = false

    /// Pops the grabbing cursor exactly once, even when the drag never reaches `mouseUp`
    /// (the view left its window mid-drag).
    private func releaseCursor() {
        guard isCursorPushed else { return }
        isCursorPushed = false
        NSCursor.pop()
    }

    override func viewWillMove(toWindow newWindow: NSWindow?) {
        super.viewWillMove(toWindow: newWindow)
        if newWindow == nil {
            dragOrigin = nil
            releaseCursor()
        }
    }

    override func mouseDragged(with event: NSEvent) {
        guard let origin = dragOrigin else { return }
        let dx = event.locationInWindow.x - dragStart.x
        let dy = event.locationInWindow.y - dragStart.y
        let limit = NSPoint(
            x: max(0, canvas.frame.width - contentSize.width),
            y: max(0, canvas.frame.height - contentSize.height)
        )
        // The window's y axis points up, the flipped document's down.
        let target = NSPoint(
            x: min(max(origin.x - dx, 0), limit.x),
            y: min(max(origin.y + dy, 0), limit.y)
        )
        contentView.scroll(to: target)
        reflectScrolledClipView(contentView)
    }

    override func mouseUp(with event: NSEvent) {
        dragOrigin = nil
        releaseCursor()
    }
}

/// The scrolled document: flipped so offsets count from the top, open hand over it.
final class ZoomPanCanvas: NSView {
    override var isFlipped: Bool { true }

    override func resetCursorRects() {
        addCursorRect(bounds, cursor: .openHand)
    }
}

/// The current zoom of a `ZoomPanScrollView`, for the chrome around it.
@MainActor
@Observable
final class ZoomPanModel {
    private(set) var scale: Double = 1
    @ObservationIgnored weak var surface: ZoomPanScrollView?

    func attach(_ surface: ZoomPanScrollView) {
        self.surface = surface
        surface.onScale = { [weak self] in self?.scale = $0 }
    }
}
