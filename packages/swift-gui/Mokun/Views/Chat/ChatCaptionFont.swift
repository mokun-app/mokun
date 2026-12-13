import SwiftUI

extension MokunType {
    /// Secondary tool-row text: one point under the chat text size, never under the section-label floor.
    static func chatCaption(_ fontSize: Double, weight: Font.Weight = .regular) -> Font {
        chatUi(max(Double(sectionLabel), fontSize - 1), weight: weight)
    }
}
