import CoreGraphics
import Foundation

/// How wide a markdown table column may grow, by kind of content, and the horizontal padding of a
/// cell. A client picks the bounds that suit its chat column.
public struct TableColumnBounds: Equatable, Sendable {
    public var prose: ClosedRange<CGFloat>
    public var path: ClosedRange<CGFloat>
    /// Both sides of a cell together.
    public var cellPadding: CGFloat

    public init(prose: ClosedRange<CGFloat>, path: ClosedRange<CGFloat>, cellPadding: CGFloat) {
        self.prose = prose
        self.path = path
        self.cellPadding = cellPadding
    }

    /// A desktop chat column.
    public static let wide = TableColumnBounds(prose: 128...420, path: 220...560, cellPadding: 28)
    /// A phone's chat column: a long cell wraps within about two thirds of the screen width.
    public static let narrow = TableColumnBounds(prose: 84...240, path: 140...280, cellPadding: 24)
}

/// Column geometry derived from the cell text alone. Value-equal for equal content, so only the
/// fits-or-scrolls decision reads the container width.
public struct MarkdownTableLayout: Equatable, Sendable {
    public let colCount: Int
    public let pathColumns: [Bool]
    public let naturalWidths: [CGFloat]
    public let naturalTotal: CGFloat
    /// The narrowest each column may get without breaking its longest word.
    public let minimumWidths: [CGFloat]

    /// `measure` gives the drawn width of a cell's text in the client's cell font; without it a
    /// width is estimated from the character count.
    public init(
        headers: [String], rows: [[String]], fontSize: CGFloat, bounds: TableColumnBounds = .wide,
        measure: ((String) -> CGFloat)? = nil
    ) {
        let count = max(headers.count, rows.map(\.count).max() ?? 0)
        var paths: [Bool] = []
        var widths: [CGFloat] = []
        var minimums: [CGFloat] = []
        for column in 0..<count {
            let samples = ([column < headers.count ? headers[column] : ""]
                + rows.map { column < $0.count ? $0[column] : "" })
                .map(MarkdownTableText.stripInlineMarkdown)
            let filled = samples.filter { !$0.isEmpty }
            let isPath = !filled.isEmpty && filled.filter(MarkdownTableText.isPathLike).count * 2 >= filled.count
            paths.append(isPath)
            let perChar = isPath ? Swift.max(7.2, fontSize * 0.54) : Swift.max(6.8, fontSize * 0.48)
            let width: (String) -> CGFloat = measure ?? { CGFloat($0.count) * perChar }
            // An estimate keeps a little headroom; a measured width only rounds up.
            let headroom: CGFloat = isPath ? 0 : (measure == nil ? 6 : 2)
            let text = samples.map(width).max() ?? 0
            let word = samples.flatMap { $0.split(whereSeparator: \.isWhitespace).map { width(String($0)) } }.max() ?? 0
            let range = isPath ? bounds.path : bounds.prose
            let natural = min(range.upperBound, max(range.lowerBound, text + bounds.cellPadding + headroom))
            widths.append(natural)
            // One very long word may break rather than push the whole table into sideways scrolling.
            let wordFloor = min(word + bounds.cellPadding + headroom, range.upperBound / 2)
            minimums.append(isPath ? natural : min(natural, max(range.lowerBound, wordFloor)))
        }
        colCount = count
        pathColumns = paths
        naturalWidths = widths
        naturalTotal = widths.reduce(0, +)
        minimumWidths = minimums
    }

    /// Widths that fill `containerWidth` exactly: spare width shared out as in `resolvedWidths`, or
    /// a shortfall taken from each column in proportion to how far it can shrink toward its minimum.
    /// Nil when even the minimums do not fit, and the table has to scroll sideways.
    public func fittedWidths(for containerWidth: CGFloat) -> [CGFloat]? {
        guard containerWidth > 0, !naturalWidths.isEmpty else { return nil }
        let usable = containerWidth - 2
        if naturalTotal <= usable { return resolvedWidths(for: containerWidth) }
        let minimumTotal = minimumWidths.reduce(0, +)
        guard minimumTotal <= usable else { return nil }
        let slack = naturalTotal - minimumTotal
        guard slack > 0 else { return minimumWidths }
        let keep = (usable - minimumTotal) / slack
        return zip(naturalWidths, minimumWidths).map { natural, minimum in minimum + (natural - minimum) * keep }
    }

    public func isPath(_ column: Int) -> Bool {
        pathColumns.indices.contains(column) && pathColumns[column]
    }

    public func needsHorizontalScroll(containerWidth: CGFloat) -> Bool {
        guard containerWidth > 0 else { return false }
        return naturalTotal > containerWidth - 2
    }

    /// The widths to draw at: natural when the table scrolls, else the spare width shared out over
    /// the prose columns in proportion to their natural width (path columns keep theirs).
    public func resolvedWidths(for containerWidth: CGFloat) -> [CGFloat] {
        guard !naturalWidths.isEmpty else { return [] }
        let usable = max(0, containerWidth - 2)
        guard usable > naturalTotal else { return naturalWidths }

        let extra = usable - naturalTotal
        let flexibleTotal = zip(naturalWidths, pathColumns)
            .filter { !$0.1 }
            .map(\.0)
            .reduce(0, +)
        guard flexibleTotal > 0 else { return naturalWidths }

        return zip(naturalWidths, pathColumns).map { width, isPath in
            guard !isPath else { return width }
            return width + extra * (width / flexibleTotal)
        }
    }
}

/// What a table cell's text is, read without rendering it.
public enum MarkdownTableText {
    private nonisolated static let inlineMarkerScalars: Set<Unicode.Scalar> = ["*", "_", "`", "[", "]", "(", ")"]

    private nonisolated static var linkPattern: Regex<(Substring, Substring)> { /\[([^\]]*)\]\([^)]*\)/ }

    /// A link cell must reach the prose renderer: a plain path column would print its label and
    /// destination as unclickable text.
    public nonisolated static func containsLink(_ text: String) -> Bool {
        text.contains(linkPattern)
    }

    /// Visible text of a cell: a link contributes its label, never its destination.
    public nonisolated static func stripInlineMarkdown(_ text: String) -> String {
        var scalars = String.UnicodeScalarView()
        for scalar in text.replacing(linkPattern, with: { String($0.1) }).unicodeScalars
        where !inlineMarkerScalars.contains(scalar) {
            scalars.append(scalar)
        }
        return String(scalars).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    public nonisolated static func isPathLike(_ text: String) -> Bool {
        guard !text.isEmpty else { return false }
        if text.contains("/") || text.contains("\\") { return hasPathShape(text) }
        if text.contains(" ") { return false }
        if text.count < 4 || text.count > 96 { return false }

        let parts = text.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count >= 2, let ext = parts.last, !ext.isEmpty, ext.count <= 8 else { return false }
        let name = parts.dropLast().joined(separator: ".")
        guard !name.isEmpty else { return false }
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")
        return name.unicodeScalars.allSatisfy { allowed.contains($0) }
            && ext.unicodeScalars.allSatisfy { allowed.contains($0) }
    }

    /// A slash alone is not a path ("and/or", "24/7", "N/A"): it takes a root marker, three
    /// segments or a file extension, and some letters.
    private nonisolated static func hasPathShape(_ text: String) -> Bool {
        if text.contains(" / ") { return false }
        let segments = text.split(whereSeparator: { $0 == "/" || $0 == "\\" })
        guard text.contains(where: \.isLetter), !segments.isEmpty else { return false }
        if text.hasPrefix("/") || text.hasPrefix("~") || text.hasPrefix("./") || text.hasPrefix("../") { return true }
        if segments.count >= 3 { return true }
        guard segments.count == 2, let last = segments.last,
              let dot = last.lastIndex(of: "."), dot != last.startIndex else { return false }
        let ext = last[last.index(after: dot)...]
        return !ext.isEmpty && ext.count <= 8 && ext.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
    }
}
