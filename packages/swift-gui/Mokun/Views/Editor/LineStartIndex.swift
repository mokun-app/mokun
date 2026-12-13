import Foundation

/// UTF-16 offsets of the first character of every line of a text buffer,
/// patched in place by each edit instead of rescanned. The gutter keeps one
/// per editor; an edit costs the lines after it (one pass over an `Int` array),
/// not the whole buffer.
struct LineStartIndex: Equatable {
    private(set) var starts: [Int] = [0]

    init() {}

    init(_ text: NSString) {
        starts = [0] + Self.newlineOffsets(in: text, range: NSRange(location: 0, length: text.length)).map { $0 + 1 }
    }

    var lineCount: Int { starts.count }

    /// Index of the line holding `location` (0-based).
    func line(containing location: Int) -> Int {
        var low = 0
        var high = starts.count - 1
        while low < high {
            let mid = (low + high + 1) / 2
            if starts[mid] <= location { low = mid } else { high = mid - 1 }
        }
        return low
    }

    /// `replaced` is the range the edit removed (pre-edit offsets); `text` is the
    /// buffer after the edit, where the replacement occupies `newLength` units
    /// from `replaced.location`.
    mutating func applyEdit(replaced: NSRange, newLength: Int, in text: NSString) {
        let delta = newLength - replaced.length
        let removeFrom = firstIndex(whereStartExceeds: replaced.location)
        let removeTo = firstIndex(whereStartExceeds: NSMaxRange(replaced))
        var inserted = Self.newlineOffsets(
            in: text,
            range: NSRange(location: replaced.location, length: newLength)
        ).map { $0 + 1 }
        if delta != 0 {
            for index in removeTo..<starts.count { starts[index] += delta }
        }
        inserted.append(contentsOf: starts[removeTo...])
        starts.replaceSubrange(removeFrom..., with: inserted)
    }

    private func firstIndex(whereStartExceeds offset: Int) -> Int {
        var low = 0
        var high = starts.count
        while low < high {
            let mid = (low + high) / 2
            if starts[mid] > offset { high = mid } else { low = mid + 1 }
        }
        return low
    }

    /// Offsets of every `\n` in `range`, read through a fixed buffer rather than
    /// one `character(at:)` bridge call per unit.
    static func newlineOffsets(in text: NSString, range: NSRange) -> [Int] {
        var offsets: [Int] = []
        let chunk = 16_384
        var buffer = [unichar](repeating: 0, count: chunk)
        var position = range.location
        let end = NSMaxRange(range)
        while position < end {
            let count = min(chunk, end - position)
            text.getCharacters(&buffer, range: NSRange(location: position, length: count))
            for index in 0..<count where buffer[index] == 0x0A { offsets.append(position + index) }
            position += count
        }
        return offsets
    }
}
