import Foundation

/// A new text for the field as the one range that differs, so that text before it is left in place,
/// and where the selection (UTF-16, as the text view counts) goes with it.
struct ComposerTextEdit: Equatable {
    let range: NSRange
    let replacement: String
    let selection: NSRange

    init(from old: String, to new: String, selection: NSRange) {
        let before = Array(old.utf16)
        let after = Array(new.utf16)
        let shorter = min(before.count, after.count)
        var prefix = 0
        while prefix < shorter, before[prefix] == after[prefix] { prefix += 1 }
        // Never between the two halves of a surrogate pair.
        if prefix > 0, UTF16.isLeadSurrogate(before[prefix - 1]) { prefix -= 1 }
        var suffix = 0
        while suffix < shorter - prefix, before[before.count - 1 - suffix] == after[after.count - 1 - suffix] {
            suffix += 1
        }
        if suffix > 0, UTF16.isTrailSurrogate(before[before.count - suffix]) { suffix -= 1 }
        let replaced = NSRange(location: prefix, length: before.count - suffix - prefix)
        let inserted = after.count - suffix - prefix
        range = replaced
        replacement = String(decoding: after[prefix..<(prefix + inserted)], as: UTF16.self)

        let caretInsertion = selection.length == 0 && replaced.length == 0 && selection.location == replaced.location
        if NSMaxRange(selection) <= replaced.location && !caretInsertion {
            self.selection = selection
        } else if selection.location >= NSMaxRange(replaced) && !caretInsertion {
            self.selection = NSRange(location: selection.location + inserted - replaced.length, length: selection.length)
        } else {
            self.selection = NSRange(location: prefix + inserted, length: 0)
        }
    }
}
