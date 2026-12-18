// Chat/ComposerTierMeter.swift
// What the composer's tier choice reads: the width the column offers the card, and the width the bar
// needs at each tier. `ComposerWidthTier.widest(fitting:needs:)` joins them, so the bar drops exactly as
// many labels as its own content requires, whatever the surface adds to it (approval chip, talk label).

import SwiftUI

/// Reports the width its content is offered, not the width the content asks for. A bar wider than its
/// column would otherwise stretch the very view that measures it and report its own overflow.
struct OfferedWidth: ViewModifier {
    @Binding var width: CGFloat

    func body(content: Content) -> some View {
        FillsOfferedWidth { content }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { newWidth in
                withoutAnimation { width = newWidth }
            }
    }
}

private struct FillsOfferedWidth: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let subview = subviews.first else { return .zero }
        let size = subview.sizeThatFits(proposal)
        return CGSize(width: proposal.width ?? size.width, height: size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(
            at: bounds.origin,
            anchor: .topLeading,
            proposal: ProposedViewSize(width: bounds.width, height: proposal.height)
        )
    }
}

/// Invisible copies of the bar at every tier that can fall short, each at its ideal width; the narrowest
/// tier is the floor and needs no copy.
struct ComposerTierMeter<Bar: View>: View {
    @Binding var needs: [ComposerWidthTier: CGFloat]
    let bar: (ComposerWidthTier) -> Bar

    var body: some View {
        ZStack(alignment: .topLeading) {
            ForEach(Array(ComposerWidthTier.allCases.dropLast()), id: \.self) { tier in
                bar(tier)
                    .padding(.horizontal, ComposerWidthTier.barInset)
                    .fixedSize(horizontal: true, vertical: false)
                    .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width in
                        withoutAnimation { needs[tier] = width }
                    }
            }
        }
        .frame(width: 0, height: 0, alignment: .topLeading)
        .hidden()
        .allowsHitTesting(false)
        .focusable(false)
        .disabled(true)
    }
}

private func withoutAnimation(_ change: () -> Void) {
    var transaction = Transaction()
    transaction.disablesAnimations = true
    withTransaction(transaction, change)
}
