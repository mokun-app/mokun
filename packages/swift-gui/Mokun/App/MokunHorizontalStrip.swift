import AppKit
import MokunGUIKit
import SwiftUI

/// Horizontally scrolling row (provider cards, chip rows …): a plain mouse
/// wheel scrolls it sideways, and an edge fades while more content lies beyond
/// it, so the row reads as scrollable without a scroll bar. One owner for the
/// wheel router; the extent and the fade mask live in MokunGUIKit, shared with
/// the Companion — no per-view `NSEvent` monitor or gradient mask.
struct MokunHorizontalStrip<Content: View>: View {
    var fadeWidth: CGFloat = 32
    @ViewBuilder let content: () -> Content

    @State private var position = ScrollPosition(edge: .leading)
    @State private var extent = ScrollEdgeExtent()
    @State private var wheel = HorizontalWheelRouter()

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            content()
        }
        .scrollPosition($position)
        .onScrollEdgeExtentChange(.horizontal) { next in
            extent = next
            wheel.extent = next
        }
        .scrollEdgeFade(extent, axis: .horizontal, width: fadeWidth, animation: MokunMotion.quick)
        .onHover { wheel.isHovering = $0 }
        .onAppear {
            let position = $position
            wheel.scrollTo = { x in position.wrappedValue.scrollTo(x: x) }
            wheel.start()
        }
        .onDisappear { wheel.stop() }
    }
}

/// Local scroll-wheel monitor for one strip; acts only while the pointer is
/// over it.
@MainActor
final class HorizontalWheelRouter {
    var isHovering = false
    var extent = ScrollEdgeExtent()
    var scrollTo: ((CGFloat) -> Void)?
    private var monitor: Any?

    func start() {
        guard monitor == nil else { return }
        monitor = NSEvent.addLocalMonitorForEvents(matching: .scrollWheel) { [weak self] event in
            let dx = event.scrollingDeltaX
            let dy = event.scrollingDeltaY
            let precise = event.hasPreciseScrollingDeltas
            let consumed = MainActor.assumeIsolated {
                self?.route(dx: dx, dy: dy, precise: precise) ?? false
            }
            return consumed ? nil : event
        }
    }

    func stop() {
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
    }

    private func route(dx: CGFloat, dy: CGFloat, precise: Bool) -> Bool {
        guard isHovering,
              let scrollTo,
              let next = extent.offset(wheelDeltaX: dx, deltaY: dy, precise: precise)
        else { return false }
        scrollTo(next)
        // Wheel events can arrive faster than the geometry callback; advance
        // from the offset just requested, not the last one laid out.
        extent.offset = next
        return true
    }
}
