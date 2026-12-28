import SwiftUI

// MARK: - Flow layout (wrapping HStack)

/// Wrapping HStack, shared by every chip list. `fillsWidth` keeps the proposed
/// width (chips start at the leading edge of a full-width row); without it the
/// layout is as wide as its widest row. With no proposed width the widest row
/// is the size, never infinity.
struct FlowLayout: Layout {
    var spacing: CGFloat = 6
    var fillsWidth = true

    /// A child keeps its ideal size; only one wider than the row is offered the
    /// row width, so it truncates instead of spilling past the container.
    private func rowProposal(for subview: LayoutSubview, width: CGFloat) -> ProposedViewSize {
        guard width.isFinite, subview.sizeThatFits(.unspecified).width > width else { return .unspecified }
        return ProposedViewSize(width: width, height: nil)
    }

    private func rows(_ subviews: Subviews, width: CGFloat) -> (positions: [CGPoint], size: CGSize) {
        var positions: [CGPoint] = []
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, widest: CGFloat = 0
        for subview in subviews {
            let size = subview.sizeThatFits(rowProposal(for: subview, width: width))
            if x > 0, x + size.width > width {
                x = 0
                y += rowHeight + spacing
                rowHeight = 0
            }
            positions.append(CGPoint(x: x, y: y))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
            widest = max(widest, x - spacing)
        }
        return (positions, CGSize(width: widest, height: y + rowHeight))
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let laidOut = rows(subviews, width: proposal.width ?? .infinity)
        guard fillsWidth, let width = proposal.width, width.isFinite else { return laidOut.size }
        return CGSize(width: width, height: laidOut.size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let laidOut = rows(subviews, width: bounds.width)
        for (subview, point) in zip(subviews, laidOut.positions) {
            subview.place(at: CGPoint(x: bounds.minX + point.x, y: bounds.minY + point.y), anchor: .topLeading, proposal: rowProposal(for: subview, width: bounds.width))
        }
    }
}
