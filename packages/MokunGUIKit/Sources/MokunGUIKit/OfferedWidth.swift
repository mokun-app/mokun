import SwiftUI

public extension View {
    /// Fills the offered width and reports it, for content that lays itself out from
    /// that number. The frame needs `minWidth: 0`: without it content that is as wide
    /// as the last report keeps the view that wide, and it never follows a column
    /// that got narrower.
    func reportsOfferedWidth(
        alignment: Alignment = .leading,
        _ action: @escaping (CGFloat) -> Void
    ) -> some View {
        frame(minWidth: 0, maxWidth: .infinity, alignment: alignment)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { action($0) }
    }
}
