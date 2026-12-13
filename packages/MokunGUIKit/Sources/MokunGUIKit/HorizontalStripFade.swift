import SwiftUI

/// Scroll extent of a horizontal chip / tab / card row and the rule that turns
/// a vertical wheel notch into a sideways offset. Pure, so Mac and Companion
/// share one definition of "which edge hides content".
public struct HorizontalStripExtent: Equatable, Sendable {
    /// Points one non-precise wheel notch moves the strip (line-based mice
    /// report ~1 per notch; trackpads and Magic Mouse report points).
    public static let lineStep: CGFloat = 36

    public var offset: CGFloat
    public var contentWidth: CGFloat
    public var visibleWidth: CGFloat

    public init(offset: CGFloat = 0, contentWidth: CGFloat = 0, visibleWidth: CGFloat = 0) {
        self.offset = offset
        self.contentWidth = contentWidth
        self.visibleWidth = visibleWidth
    }

    public var maxOffset: CGFloat { max(0, contentWidth - visibleWidth) }
    public var hidesLeading: Bool { offset > 0.5 }
    public var hidesTrailing: Bool { offset < maxOffset - 0.5 }

    /// The offset a mostly vertical wheel event scrolls to, or nil when the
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
    /// Reports the extent of the horizontal `ScrollView` this is applied to
    /// whenever its offset or size changes — the one place the scroll-geometry
    /// glue lives, so strips and tables read "which edge hides content" alike.
    public func onHorizontalStripExtentChange(
        _ action: @escaping (HorizontalStripExtent) -> Void
    ) -> some View {
        onScrollGeometryChange(for: HorizontalStripExtent.self) { geometry in
            HorizontalStripExtent(
                offset: geometry.contentOffset.x,
                contentWidth: geometry.contentSize.width,
                visibleWidth: geometry.containerSize.width
            )
        } action: { _, next in
            action(next)
        }
    }

    /// Fades the edge of a horizontal row that has content beyond it; an edge
    /// with nothing hidden stays crisp. `animation` is the client's own motion
    /// token (it already honours Reduce Motion).
    public func horizontalStripFade(
        _ extent: HorizontalStripExtent,
        width: CGFloat = 32,
        animation: Animation?
    ) -> some View {
        mask {
            HStack(spacing: 0) {
                LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: .trailing)
                    .frame(width: extent.hidesLeading ? width : 0)
                Rectangle().fill(.black)
                LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: extent.hidesTrailing ? width : 0)
            }
            .animation(animation, value: extent.hidesLeading)
            .animation(animation, value: extent.hidesTrailing)
        }
    }
}
