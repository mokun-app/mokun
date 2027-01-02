// Chat/ComposerFileReference.swift
// A Folder-tab row dragged toward the composer. It travels beside the row's
// file URL, so the tree keeps moving files and Finder keeps copying them,
// while the composer reads this type first and writes an `@` reference instead
// of attaching a copy.

import AppKit

struct ComposerFileReference: Codable, Equatable {
    /// Folder-relative path of the dragged row.
    let path: String
    /// Absolute root the path is relative to.
    let root: String
    let isDirectory: Bool

    static let typeIdentifier = "app.mokun.explorer-file-reference"
    static let pasteboardType = NSPasteboard.PasteboardType(typeIdentifier)

    func register(on provider: NSItemProvider) {
        guard let data = try? JSONEncoder().encode(self) else { return }
        provider.registerDataRepresentation(forTypeIdentifier: Self.typeIdentifier, visibility: .all) { completion in
            completion(data, nil)
            return nil
        }
    }

    static func isPresent(in pasteboard: NSPasteboard) -> Bool {
        pasteboard.types?.contains(pasteboardType) == true
    }

    static func read(from pasteboard: NSPasteboard) -> ComposerFileReference? {
        guard let data = pasteboard.data(forType: pasteboardType) else { return nil }
        return try? JSONDecoder().decode(Self.self, from: data)
    }

    /// The `@` token for the draft. Relative paths resolve into the chat's
    /// working folder, so the short form holds only for a drag from that
    /// folder; any other root is written out absolute.
    func token(workingFolder: String?) -> String {
        if let workingFolder, Self.isSameFolder(root, workingFolder) {
            return ComposerTokenHighlight.fileToken(for: path)
        }
        let absolute = URL(fileURLWithPath: root).appendingPathComponent(path).path
        return ComposerTokenHighlight.fileToken(for: absolute)
    }

    /// What replaces `range` in `text`: the token plus a closing space, led by
    /// one when the caret sits against a word (an `@` only starts a token after whitespace).
    static func insertion(of token: String, into text: String, replacing range: NSRange) -> String {
        let units = Array(text.utf16)
        var needsLead = false
        if range.location > 0, range.location <= units.count {
            let before = units[range.location - 1]
            needsLead = !(Unicode.Scalar(before).map(CharacterSet.whitespacesAndNewlines.contains) ?? false)
        }
        return (needsLead ? " " : "") + token + " "
    }

    private static func isSameFolder(_ lhs: String, _ rhs: String) -> Bool {
        URL(fileURLWithPath: lhs).standardizedFileURL.path == URL(fileURLWithPath: rhs).standardizedFileURL.path
    }
}

/// What a drop on the composer's text means: a Folder-tab row writes a
/// reference, anything else attachable (Finder files, images) attaches.
enum ComposerDrop: Equatable {
    case reference(ComposerFileReference)
    case attach
    case none

    static func route(_ pasteboard: NSPasteboard) -> ComposerDrop {
        if let reference = ComposerFileReference.read(from: pasteboard) { return .reference(reference) }
        return ChatAttachmentSupport.pasteboardHasAttachableContent(pasteboard) ? .attach : .none
    }
}

extension SendableTextView {
    /// Writes the reference at the caret, or at the end while the composer is
    /// not focused (its stored selection says nothing about where the user was).
    func insertFileReference(_ reference: ComposerFileReference) {
        let length = (string as NSString).length
        let range = window?.firstResponder === self
            ? selectedRange()
            : NSRange(location: length, length: 0)
        let text = ComposerFileReference.insertion(
            of: reference.token(workingFolder: workingFolder),
            into: string,
            replacing: range
        )
        guard shouldChangeText(in: range, replacementString: text) else { return }
        replaceCharacters(in: range, with: text)
        setSelectedRange(NSRange(location: range.location + (text as NSString).length, length: 0))
        didChangeText()
        window?.makeFirstResponder(self)
    }
}
