import MokunGUIKit
import SwiftUI

/// Horizontally scrolling row (attachment chips, filter chips, thumbnails): an edge fades while
/// more content lies beyond it, so the row reads as scrollable without a scroll bar. One owner
/// for the fade — the extent and mask live in MokunGUIKit, shared with the Mac strip.
struct CompanionHorizontalStrip<Content: View>: View {
    var fadeWidth: CGFloat = 32
    @ViewBuilder let content: () -> Content

    @State private var extent = ScrollEdgeExtent()

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            content()
        }
        .onScrollEdgeExtentChange(.horizontal) { extent = $0 }
        .scrollEdgeFade(extent, axis: .horizontal, width: fadeWidth, animation: CompanionMotion.quick)
    }
}
