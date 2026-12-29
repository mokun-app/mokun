import MokunGUIKit
import SwiftUI

/// A list that is as tall as its content while there is room, and scrolls once there is not. It then shows
/// that it does: the edge hiding content fades and the scroll bar flashes. Tauri twin `ScrollArea`.
struct MokunScrollArea<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        FittingHeightLayout {
            ScrollView(.vertical) { content() }.mokunScrollCue()
        }
    }
}

extension View {
    /// The cue that a vertical `ScrollView` holds more than it shows. Goes on the scroll view itself, inside
    /// any background or border, which would fade with it.
    func mokunScrollCue() -> some View { modifier(ScrollCue()) }
}

private struct ScrollCue: ViewModifier {
    @State private var extent = ScrollEdgeExtent()

    func body(content: Content) -> some View {
        content
            .scrollBounceBehavior(.basedOnSize)
            .scrollIndicatorsFlash(onAppear: true)
            .scrollIndicatorsFlash(trigger: extent.maxOffset > 0)
            .onScrollEdgeExtentChange(.vertical) { extent = $0 }
            .scrollEdgeFade(extent, axis: .vertical, animation: MokunMotion.quick)
    }
}

/// Gives a scroll view its content's height, capped by the height on offer.
struct FittingHeightLayout: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let scroller = subviews.first else { return .zero }
        let ideal = scroller.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
        return CGSize(width: proposal.width ?? ideal.width, height: min(ideal.height, proposal.height ?? .infinity))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(bounds.size))
    }
}
