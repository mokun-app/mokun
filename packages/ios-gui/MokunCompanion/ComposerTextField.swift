import MokunGUIKit
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// The composer's text field: a `UITextView`, because a SwiftUI text field pastes text only. Holding
/// the field offers Paste for a picture or file on the clipboard too, and pasting one attaches it
/// (`onPasteFiles`); text pastes as text. It grows with its text up to `ComposerFieldHeight.cap`, then
/// scrolls.
///
/// The prompt is SwiftUI text over the view, not a label inside it: the text view stacks its own
/// layout views above any subview it is given, so a label there vanished once the field had focus.
struct ComposerTextField: View {
    @Binding var text: String
    let prompt: String
    let font: CompanionFont
    let onPasteFiles: ([NSItemProvider]) -> Void

    var body: some View {
        ComposerTextView(text: $text, prompt: prompt, font: font, onPasteFiles: onPasteFiles)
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
        // Always on: switching scrolling on and off as the text crosses the cap reset the offset.
        view.isScrollEnabled = true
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

    /// Its text's height, at most `ComposerFieldHeight.cap`; past that the view scrolls inside it. Measured
    /// on a twin outside the window: measuring the field itself re-lays its text out and threw the
    /// visible lines back to the top on every key.
    func sizeThatFits(_ proposal: ProposedViewSize, uiView view: FilePasteTextView, context: Context) -> CGSize? {
        let width = proposal.width ?? view.bounds.width
        guard width > 0, let font = view.font else { return nil }
        let content = ComposerFieldHeight.contentHeight(of: view.text ?? "", font: font, width: width)
        let cap = ComposerFieldHeight.cap(lineHeight: font.lineHeight, windowHeight: view.window?.bounds.height)
        return CGSize(width: width, height: ComposerFieldHeight.height(content: content, lineHeight: font.lineHeight, cap: cap))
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
                swipeStartedAtTop = view.contentOffset.y <= -view.adjustedContentInset.top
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

/// How tall the composer's field is: its text, at least one line, at most a share of the window.
@MainActor
enum ComposerFieldHeight {
    /// The field grows to this share of the window before it scrolls: about ten lines on a phone held
    /// upright, fewer at large text sizes or in landscape. @provenance design
    static let windowShare: CGFloat = 0.3
    /// Lines the field may reach before it knows its window. @provenance design
    static let fallbackLines: CGFloat = 5

    private static let twin: UITextView = {
        let view = UITextView()
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.isScrollEnabled = false
        return view
    }()

    /// The height `text` lays out to in `font` at `width`, with the field's own line breaking.
    static func contentHeight(of text: String, font: UIFont, width: CGFloat) -> CGFloat {
        twin.font = font
        twin.text = text
        return ceil(twin.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height)
    }

    static func cap(lineHeight: CGFloat, windowHeight: CGFloat?) -> CGFloat {
        guard let windowHeight, windowHeight > 0 else { return ceil(lineHeight * fallbackLines) }
        return max(ceil(lineHeight), floor(windowHeight * windowShare))
    }

    nonisolated static func height(content: CGFloat, lineHeight: CGFloat, cap: CGFloat) -> CGFloat {
        max(ceil(lineHeight), min(content, cap))
    }
}

/// A text view whose Paste also takes pictures and files, handed to `onPasteFiles`.
final class FilePasteTextView: UITextView {
    var onPasteFiles: (([NSItemProvider]) -> Void)?

    /// A new line scrolls the caret into view before the field has grown to show it; once the text fits
    /// again it sits at the top, so the lines do not slide up and back down.
    override func layoutSubviews() {
        super.layoutSubviews()
        let top = -adjustedContentInset.top
        if contentSize.height <= bounds.height + 0.5, contentOffset.y != top {
            contentOffset.y = top
        }
    }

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
