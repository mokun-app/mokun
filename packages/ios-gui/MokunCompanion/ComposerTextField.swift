import MokunGUIKit
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// The composer's text field: a `UITextView`, because a SwiftUI text field pastes text only. Holding
/// the field offers Paste for a picture or file on the clipboard too, and pasting one attaches it
/// (`onPasteFiles`); text pastes as text. It grows with its text up to `maxLines`, then scrolls.
///
/// The prompt is SwiftUI text over the view, not a label inside it: the text view stacks its own
/// layout views above any subview it is given, so a label there vanished once the field had focus.
struct ComposerTextField: View {
    @Binding var text: String
    let prompt: String
    let font: CompanionFont
    var maxLines = 5
    let onPasteFiles: ([NSItemProvider]) -> Void

    var body: some View {
        ComposerTextView(text: $text, prompt: prompt, font: font, maxLines: maxLines, onPasteFiles: onPasteFiles)
            .overlay(alignment: .topLeading) {
                if text.isEmpty {
                    Text(prompt)
                        .companionFont(font)
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .lineLimit(1)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
    }
}

private struct ComposerTextView: UIViewRepresentable {
    @Binding var text: String
    let prompt: String
    let font: CompanionFont
    let maxLines: Int
    let onPasteFiles: ([NSItemProvider]) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    func makeCoordinator() -> Coordinator { Coordinator(text: $text) }

    func makeUIView(context: Context) -> FilePasteTextView {
        let view = FilePasteTextView()
        view.delegate = context.coordinator
        view.backgroundColor = .clear
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.textColor = UIColor(CompanionTheme.ink)
        view.tintColor = UIColor(CompanionTheme.ink)
        view.isScrollEnabled = false
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let swipe = UIPanGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.swipe(_:)))
        swipe.delegate = context.coordinator
        swipe.cancelsTouchesInView = false
        view.addGestureRecognizer(swipe)
        return view
    }

    func updateUIView(_ view: FilePasteTextView, context: Context) {
        context.coordinator.text = $text
        view.onPasteFiles = onPasteFiles
        let uiFont = font.uiFont(at: typeSize)
        if view.font != uiFont { view.font = uiFont }
        // Dictation, an edit or a share writes the binding: show it, caret at the end.
        if view.text != text {
            view.text = text
            view.selectedRange = NSRange(location: (text as NSString).length, length: 0)
        }
        view.accessibilityLabel = prompt
    }

    /// Its text's height, at most `maxLines` lines; past that the view scrolls inside it.
    func sizeThatFits(_ proposal: ProposedViewSize, uiView view: FilePasteTextView, context: Context) -> CGSize? {
        let width = proposal.width ?? view.bounds.width
        guard width > 0, let font = view.font else { return nil }
        let content = view.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
        let cap = ceil(font.lineHeight * CGFloat(maxLines))
        let scrolls = content > cap
        if view.isScrollEnabled != scrolls { DispatchQueue.main.async { view.isScrollEnabled = scrolls } }
        return CGSize(width: width, height: max(ceil(font.lineHeight), min(content, cap)))
    }

    final class Coordinator: NSObject, UITextViewDelegate, UIGestureRecognizerDelegate {
        var text: Binding<String>
        /// Whether the stroke began with the text at its top; a flick that scrolls long text back up
        /// is reading, not putting the keyboard away.
        private var swipeStartedAtTop = false

        init(text: Binding<String>) { self.text = text }

        func textViewDidChange(_ view: UITextView) {
            if text.wrappedValue != view.text { text.wrappedValue = view.text }
        }

        /// A downward flick over the field hides the keyboard, beside the field's own scrolling and
        /// selection gestures.
        @MainActor @objc func swipe(_ pan: UIPanGestureRecognizer) {
            guard let view = pan.view as? UITextView else { return }
            switch pan.state {
            case .began:
                swipeStartedAtTop = !view.isScrollEnabled || view.contentOffset.y <= -view.adjustedContentInset.top
            case .ended:
                if swipeStartedAtTop, KeyboardDismiss.isSwipeDown(
                    translation: pan.translation(in: view), velocity: pan.velocity(in: view)) {
                    KeyboardDismiss.now()
                }
            default:
                break
            }
        }

        func gestureRecognizer(
            _ gestureRecognizer: UIGestureRecognizer,
            shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
        ) -> Bool {
            true
        }
    }
}

/// A text view whose Paste also takes pictures and files, handed to `onPasteFiles`.
final class FilePasteTextView: UITextView {
    var onPasteFiles: (([NSItemProvider]) -> Void)?

    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        if action == #selector(paste(_:)), ClipboardFiles.holdsFiles(types: UIPasteboard.general.types) { return true }
        return super.canPerformAction(action, withSender: sender)
    }

    override func paste(_ sender: Any?) {
        let pasteboard = UIPasteboard.general
        guard ClipboardFiles.holdsFiles(types: pasteboard.types), let onPasteFiles else { return super.paste(sender) }
        onPasteFiles(pasteboard.itemProviders)
    }
}

/// What the clipboard holds for the composer, read from its types: pictures, movies, documents and
/// archives are files; anything with text pastes as text (rich text from a note carries RTFD, a
/// document type, beside its plain text).
enum ClipboardFiles {
    static let families: [UTType] = [.image, .audiovisualContent, .compositeContent, .archive]

    static func holdsFiles(types: [String]) -> Bool {
        let resolved = types.compactMap(UTType.init)
        guard !resolved.contains(where: { $0.conforms(to: .text) }) else { return false }
        return resolved.contains { type in families.contains { type.conforms(to: $0) } }
    }
}
