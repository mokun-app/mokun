import SwiftUI

/// How far a scroller has moved along its axis, and which of its edges hide content. Pure, so Mac and
/// Companion share one definition; Tauri twin `edge-fade.ts`.
public struct ScrollEdgeExtent: Equatable, Sendable {
    /// Points one non-precise wheel notch moves a horizontal strip (line-based mice
    /// report ~1 per notch; trackpads and Magic Mouse report points).
    public static let lineStep: CGFloat = 36

    public var offset: CGFloat
    public var content: CGFloat
    public var visible: CGFloat

    public init(offset: CGFloat = 0, content: CGFloat = 0, visible: CGFloat = 0) {
        self.offset = offset
        self.content = content
        self.visible = visible
    }

    public var maxOffset: CGFloat { max(0, content - visible) }
    public var hidesLeading: Bool { offset > 0.5 }
    public var hidesTrailing: Bool { offset < maxOffset - 0.5 }

    /// The offset a mostly vertical wheel event scrolls a horizontal strip to, or nil when the
    /// event belongs to the page: horizontal gestures scroll the strip natively,
    /// and at an edge the wheel keeps scrolling the surrounding pane.
    public func offset(wheelDeltaX dx: CGFloat, deltaY dy: CGFloat, precise: Bool) -> CGFloat? {
        guard maxOffset > 0, abs(dy) > abs(dx) else { return nil }
        let step = precise ? dy : dy * Self.lineStep
        let next = min(max(offset - step, 0), maxOffset)
        return abs(next - offset) < 0.5 ? nil : next
    }
}

extension View {
    /// Reports the extent of the `ScrollView` this is applied to along `axis`
    /// whenever its offset or size changes — the one place the scroll-geometry
    /// glue lives, so every scroller reads "which edge hides content" alike.
    public func onScrollEdgeExtentChange(
        _ axis: Axis,
        _ action: @escaping (ScrollEdgeExtent) -> Void
    ) -> some View {
        onScrollGeometryChange(for: ScrollEdgeExtent.self) { geometry in
            switch axis {
            case .horizontal:
                ScrollEdgeExtent(offset: geometry.contentOffset.x, content: geometry.contentSize.width, visible: geometry.containerSize.width)
            case .vertical:
                ScrollEdgeExtent(offset: geometry.contentOffset.y, content: geometry.contentSize.height, visible: geometry.containerSize.height)
            }
        } action: { _, next in
            action(next)
        }
    }

    /// The cue that the vertical `ScrollView` this is applied to holds more than it shows: its
    /// cut edge fades and the scroll bar shows itself once. Goes inside any background or border,
    /// which would fade with it.
    public func verticalScrollCue(animation: Animation?) -> some View {
        modifier(VerticalScrollCue(animation: animation))
    }

    /// Fades the edge of a scroller that has content beyond it; an edge
    /// with nothing hidden stays crisp. `animation` is the client's own motion
    /// token (it already honours Reduce Motion).
    public func scrollEdgeFade(
        _ extent: ScrollEdgeExtent,
        axis: Axis,
        width: CGFloat = 32,
        animation: Animation?
    ) -> some View {
        let stack = axis == .horizontal ? AnyLayout(HStackLayout(spacing: 0)) : AnyLayout(VStackLayout(spacing: 0))
        let start: UnitPoint = axis == .horizontal ? .leading : .top
        let end: UnitPoint = axis == .horizontal ? .trailing : .bottom
        func edge(_ colors: [Color], hides: Bool) -> some View {
            let length = hides ? width : 0
            return LinearGradient(colors: colors, startPoint: start, endPoint: end)
                .frame(width: axis == .horizontal ? length : nil, height: axis == .vertical ? length : nil)
        }
        return mask {
            stack {
                edge([.clear, .black], hides: extent.hidesLeading)
                Rectangle().fill(.black)
                edge([.black, .clear], hides: extent.hidesTrailing)
            }
            .animation(animation, value: extent.hidesLeading)
            .animation(animation, value: extent.hidesTrailing)
        }
    }
}

private struct VerticalScrollCue: ViewModifier {
    let animation: Animation?
    @State private var extent = ScrollEdgeExtent()

    func body(content: Content) -> some View {
        content
            .scrollBounceBehavior(.basedOnSize)
            .scrollIndicatorsFlash(onAppear: true)
            .scrollIndicatorsFlash(trigger: extent.maxOffset > 0)
            .onScrollEdgeExtentChange(.vertical) { extent = $0 }
            .scrollEdgeFade(extent, axis: .vertical, animation: animation)
    }
}
