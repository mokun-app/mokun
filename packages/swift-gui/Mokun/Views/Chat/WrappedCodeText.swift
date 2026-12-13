// Chat/WrappedCodeText.swift
// Wrapped code body for question / consent surfaces (`markdownWrapsCodeBlocks`).
// SwiftUI `Text` breaks after hyphens, so `--max-files 400 --quiet` could wrap as
// `… 400 --` / `quiet …` and misstate the command the user approves. Here a line
// breaks only after whitespace; a token longer than the line wraps at the line
// edge. The text storage is the command verbatim — selection and copy return it.

import AppKit
import SwiftUI

struct WrappedCodeText: NSViewRepresentable {
    let attributed: NSAttributedString

    func makeNSView(context: Context) -> WrappedCodeTextView {
        WrappedCodeTextView()
    }

    func updateNSView(_ view: WrappedCodeTextView, context: Context) {
        view.appearance = NSAppearance(named: context.environment.colorScheme == .dark ? .darkAqua : .aqua)
        if view.textStorage?.isEqual(to: attributed) != true {
            view.textStorage?.setAttributedString(attributed)
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, nsView view: WrappedCodeTextView, context: Context) -> CGSize? {
        guard let width = proposal.width, width.isFinite, width > 0 else { return nil }
        return CGSize(width: width, height: view.fittingHeight(forWidth: width))
    }
}

/// Line-break policy shared by the view and tests: break only after whitespace.
/// When a line has no such position, TextKit falls back to character wrapping.
final class WhitespaceOnlyLineBreaks: NSObject, NSLayoutManagerDelegate {
    func layoutManager(
        _ layoutManager: NSLayoutManager,
        shouldBreakLineByWordBeforeCharacterAt charIndex: Int
    ) -> Bool {
        guard charIndex > 0, let string = layoutManager.textStorage?.string as NSString?,
              charIndex <= string.length else { return true }
        guard let scalar = Unicode.Scalar(string.character(at: charIndex - 1)) else { return true }
        return CharacterSet.whitespacesAndNewlines.contains(scalar)
    }
}

final class WrappedCodeTextView: NSTextView {
    private let breakPolicy = WhitespaceOnlyLineBreaks()

    init() {
        let storage = NSTextStorage()
        let layoutManager = NSLayoutManager()
        let container = NSTextContainer(size: NSSize(width: 100, height: CGFloat.greatestFiniteMagnitude))
        container.lineFragmentPadding = 0
        container.widthTracksTextView = true
        layoutManager.addTextContainer(container)
        storage.addLayoutManager(layoutManager)
        super.init(frame: .zero, textContainer: container)
        layoutManager.delegate = breakPolicy
        isEditable = false
        isSelectable = true
        drawsBackground = false
        backgroundColor = .clear
        textContainerInset = .zero
        isVerticallyResizable = false
        isHorizontallyResizable = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override init(frame frameRect: NSRect, textContainer container: NSTextContainer?) {
        super.init(frame: frameRect, textContainer: container)
    }

    /// Required so a drag-selection can be copied with ⌘C.
    override var acceptsFirstResponder: Bool { true }

    func fittingHeight(forWidth width: CGFloat) -> CGFloat {
        guard let container = textContainer, let layoutManager else { return 0 }
        if container.size.width != width {
            container.size = NSSize(width: width, height: CGFloat.greatestFiniteMagnitude)
        }
        layoutManager.ensureLayout(for: container)
        return ceil(layoutManager.usedRect(for: container).height)
    }

    /// Character ranges of the laid-out lines at `width` (tests pin the break policy).
    func lineRanges(forWidth width: CGFloat) -> [NSRange] {
        _ = fittingHeight(forWidth: width)
        guard let layoutManager, let container = textContainer else { return [] }
        var ranges: [NSRange] = []
        let glyphs = layoutManager.glyphRange(for: container)
        layoutManager.enumerateLineFragments(forGlyphRange: glyphs) { _, _, _, glyphRange, _ in
            ranges.append(layoutManager.characterRange(forGlyphRange: glyphRange, actualGlyphRange: nil))
        }
        return ranges
    }
}
