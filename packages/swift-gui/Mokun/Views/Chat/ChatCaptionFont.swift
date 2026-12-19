import SwiftUI

extension MokunType {
    /// Secondary tool-row text: one point under the chat text size, never under the section-label floor.
    static func chatCaption(_ fontSize: Double, weight: Font.Weight = .regular) -> Font {
        glyph(chatCaptionPoints(fontSize), weight: weight)
    }

    /// The point size of `chatCaption`, for measuring its lines.
    static func chatCaptionPoints(_ fontSize: Double) -> CGFloat {
        proseMatchedSansSize(max(Double(sectionLabel), fontSize - 1))
    }

    /// The point size of markdown set in the UI face (a whole thought): one size under `chatUi`.
    static func markdownUiPoints(_ fontSize: Double) -> CGFloat {
        proseMatchedSansSize(fontSize - 1)
    }
}
