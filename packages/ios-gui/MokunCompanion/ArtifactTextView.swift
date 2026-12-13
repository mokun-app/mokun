import MokunGUIKit
import SwiftUI
import UIKit

/// A text or source file as the phone shows it: monospaced, lines wrapped to the screen, selectable.
/// `UITextView` lays out only what is on screen, so a long log scrolls as smoothly as a short script.
struct ArtifactTextView: UIViewRepresentable {
    let text: String
    @Environment(\.dynamicTypeSize) private var typeSize

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.isEditable = false
        view.isSelectable = true
        view.alwaysBounceVertical = true
        view.dataDetectorTypes = []
        view.backgroundColor = UIColor(CompanionTheme.windowBackground)
        view.textColor = UIColor(CompanionTheme.ink)
        view.textContainerInset = UIEdgeInsets(
            top: CompanionSpace.s16, left: CompanionSpace.s12, bottom: CompanionSpace.s16, right: CompanionSpace.s12)
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        let font = MokunType.mono(CompanionType.label).uiFont(at: typeSize)
        if view.text != text { view.text = text }
        if view.font != font { view.font = font }
    }
}
