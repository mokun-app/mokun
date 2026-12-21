import SwiftUI

/// Lays the four pieces of a changing line out (order: prefix, leaving, entering, suffix). The leaving piece
/// takes no room; the end follows the middle's width as `glide` runs, the line's own width as `shrink` runs.
struct SlideLineLayout: Layout {
    var glide: Double
    var shrink: Double

    var animatableData: AnimatablePair<Double, Double> {
        get { AnimatablePair(glide, shrink) }
        set { glide = newValue.first; shrink = newValue.second }
    }

    private func geometry(_ subviews: Subviews) -> SlideLineGeometry {
        let width = subviews.map { $0.sizeThatFits(.unspecified).width }
        return SlideLineGeometry(prefix: width[0], leaving: width[1], entering: width[2], suffix: width[3])
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let natural = geometry(subviews).totalWidth(shrink: shrink)
        let height = subviews.map { $0.sizeThatFits(.unspecified).height }.max() ?? 0
        return CGSize(width: proposal.width.map { min(natural, $0) } ?? natural, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let geometry = geometry(subviews)
        let xs = [0, geometry.prefix, geometry.prefix, geometry.suffixX(glide: glide)]
        for (index, subview) in subviews.enumerated() {
            subview.place(at: CGPoint(x: bounds.minX + xs[index], y: bounds.midY), anchor: .leading, proposal: .unspecified)
        }
    }
}

/// The line while it changes: stable ends, the old middle leaving, the new one arriving.
struct SlideLine<Content: View>: View {
    let split: TextMorphSplit
    /// How far the replaced middle had arrived (see `SlideLeave`).
    let leavingFrom: Double
    let styleOld: (String) -> Content
    let styleNew: (String) -> Content
    @State private var glide = 0.0
    @State private var shrink = 0.0

    var body: some View {
        SlideLineLayout(glide: glide, shrink: shrink) {
            piece(split.prefix, styleNew)
            piece(split.leaving, styleOld).modifier(SlideLeave(from: leavingFrom))
            piece(split.entering, styleNew).modifier(SlideEnter(animated: true))
            piece(split.suffix, styleNew)
        }
        // Clips sideways to the line, not up or down: the lift and the drop stay visible.
        .mask(Rectangle().padding(.vertical, -SlideMotionTokens.lift * 4))
        .onAppear {
            withAnimation(SlideMotionTokens.inCurve.animation(duration: SlideMotionTokens.inDuration)) { glide = 1 }
            withAnimation(.easeInOut(duration: SlideTimeline.total - SlideMotionTokens.outDuration)
                .delay(SlideMotionTokens.outDuration)) { shrink = 1 }
        }
    }

    private func piece(_ text: String, _ style: (String) -> Content) -> some View {
        style(text).lineLimit(1).fixedSize()
    }
}
