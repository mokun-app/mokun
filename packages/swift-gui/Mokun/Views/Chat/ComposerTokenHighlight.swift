import AppKit
import MokunGUIKit

/// Composer draft highlighting — `@file` and `#file` references render tinted so
/// they read as structure, not prose; the rule mirrors the file popup. A leading
/// `/command` stays plain: its chip above the field shows it once.
/// A path with whitespace is written `@"path"`: the quote
/// pair must close on the same line around at least one character, otherwise
/// the token is the plain non-whitespace run. Cross-client table:
/// `contracts/composer-highlight.json` (Tauri `domain/composer-highlight.ts`).
/// Ranges are UTF-16 (`NSRange`).
struct ComposerTokenHighlight: Equatable {
    enum Kind: String, Decodable { case file }

    let kind: Kind
    let range: NSRange

    static func tokens(in text: String) -> [ComposerTokenHighlight] {
        let units = Array(text.utf16)
        var tokens: [ComposerTokenHighlight] = []
        var index = 0
        while index < units.count {
            defer { index += 1 }
            guard units[index] == hash || units[index] == at else { continue }
            if index > 0, !isWhitespace(units[index - 1]) { continue }
            let end = quotedEnd(units, signAt: index) ?? runEnd(units, from: index + 1)
            if end > index + 1 {
                tokens.append(.init(kind: .file, range: NSRange(location: index, length: end - index)))
            }
            index = end - 1
        }
        return tokens
    }

    /// Resets the editor's base colors, then tints each token run.
    @MainActor
    static func apply(to textView: NSTextView) {
        guard let storage = textView.textStorage, !textView.hasMarkedText() else { return }
        let full = NSRange(location: 0, length: storage.length)
        storage.beginEditing()
        storage.addAttribute(.foregroundColor, value: MokunTheme.editorText, range: full)
        storage.removeAttribute(.backgroundColor, range: full)
        for token in tokens(in: storage.string) {
            storage.addAttribute(.foregroundColor, value: MokunTheme.nsAccent, range: token.range)
            storage.addAttribute(
                .backgroundColor,
                value: MokunTheme.nsAccent.withAlphaComponent(0.14),
                range: token.range
            )
        }
        storage.endEditing()
        // Typing after a token must not inherit its tint.
        textView.typingAttributes[.foregroundColor] = MokunTheme.editorText
        textView.typingAttributes[.backgroundColor] = nil
    }

    /// The reference for `path`: `@path`, or `@"path"` when it holds whitespace
    /// and can be quoted (no `"` or line break inside).
    static func fileToken(for path: String) -> String {
        let scalars = path.unicodeScalars
        let hasWhitespace = scalars.contains { $0.properties.isWhitespace }
        let quotable = !scalars.contains { $0.value == UInt32(quote) || CharacterSet.newlines.contains($0) }
        return hasWhitespace && quotable ? "@\"\(path)\"" : "@\(path)"
    }

    private static let hash = UInt16(UnicodeScalar("#").value)
    private static let at = UInt16(UnicodeScalar("@").value)
    private static let quote = UInt16(UnicodeScalar("\"").value)

    private static func isWhitespace(_ unit: UInt16) -> Bool {
        guard let scalar = Unicode.Scalar(unit) else { return false }
        return scalar.properties.isWhitespace
    }

    /// End (exclusive) of the `@"…"` token starting at `signAt`, nil when it is not one.
    private static func quotedEnd(_ units: [UInt16], signAt: Int) -> Int? {
        let open = signAt + 1
        guard open < units.count, units[open] == quote else { return nil }
        var close = open + 1
        while close < units.count, units[close] != quote, !isLineBreak(units[close]) { close += 1 }
        return close > open + 1 && close < units.count && units[close] == quote ? close + 1 : nil
    }

    private static func isLineBreak(_ unit: UInt16) -> Bool {
        guard let scalar = Unicode.Scalar(unit) else { return false }
        return CharacterSet.newlines.contains(scalar)
    }

    private static func runEnd(_ units: [UInt16], from start: Int) -> Int {
        var end = start
        while end < units.count, !isWhitespace(units[end]) { end += 1 }
        return end
    }
}

extension SendableTextView {
    /// Puts a draft the app set (a starter, an edited message, another chat's draft) into the field.
    /// Replacing the text drops its attributes, and `font` then answers the system's default: the caller names it.
    func showDraft(_ text: String, font: NSFont) {
        replaceText(with: text)
        textColor = MokunTheme.editorText
        typingAttributes[.foregroundColor] = MokunTheme.editorText
        typingAttributes[.font] = font
        if let textStorage {
            let range = NSRange(location: 0, length: textStorage.length)
            textStorage.addAttribute(.foregroundColor, value: MokunTheme.editorText, range: range)
            textStorage.addAttribute(.font, value: font, range: range)
        }
        applyTokenHighlight()
    }
}

/// The composer's text font: the chat text size in the surface's body face.
struct ComposerFont: Equatable {
    let size: Double
    let face: ProseFace

    var nsFont: NSFont { MokunTheme.bodyNSFont(size: CGFloat(size), face: face) }
}

/// `updateNSView` runs on every keystroke; the font is re-applied to the whole
/// draft (a full re-layout) only when the requested size or face actually changed.
enum ComposerFontState {
    static func needsReapply(applied: ComposerFont?, requested: ComposerFont) -> Bool {
        applied != requested
    }
}
