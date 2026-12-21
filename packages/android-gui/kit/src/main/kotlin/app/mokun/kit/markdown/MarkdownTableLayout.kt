package app.mokun.kit.markdown

private val WHITESPACE = unicodeRegex("""\s+""")

/**
 * How wide a markdown table column may grow, by kind of content, and the horizontal padding of a
 * cell. A client picks the bounds that suit its chat column.
 */
public data class TableColumnBounds(
    val prose: ClosedFloatingPointRange<Double>,
    val path: ClosedFloatingPointRange<Double>,
    /** Both sides of a cell together. */
    val cellPadding: Double,
) {
    public companion object {
        /** A desktop chat column. */
        public val Wide: TableColumnBounds = TableColumnBounds(128.0..420.0, 220.0..560.0, 28.0)

        /** A phone's chat column: a long cell wraps within about two thirds of the screen width. */
        public val Narrow: TableColumnBounds = TableColumnBounds(84.0..240.0, 140.0..280.0, 24.0)
    }
}

/**
 * Column geometry derived from the cell text alone. Equal for equal content, so only the
 * fits-or-scrolls decision reads the container width. [measure] gives the drawn width of a cell's
 * text in the client's cell font; without it a width is estimated from the character count.
 */
public class MarkdownTableLayout(
    headers: List<String>,
    rows: List<List<String>>,
    fontSize: Double,
    bounds: TableColumnBounds = TableColumnBounds.Wide,
    measure: ((String) -> Double)? = null,
) {
    public val colCount: Int = maxOf(headers.size, rows.maxOfOrNull { it.size } ?: 0)
    public val pathColumns: List<Boolean>
    public val naturalWidths: List<Double>
    public val naturalTotal: Double

    /** The narrowest each column may get without breaking its longest word. */
    public val minimumWidths: List<Double>

    init {
        val paths = mutableListOf<Boolean>()
        val widths = mutableListOf<Double>()
        val minimums = mutableListOf<Double>()
        for (column in 0 until colCount) {
            val samples = (listOf(headers.getOrElse(column) { "" }) + rows.map { it.getOrElse(column) { "" } })
                .map(MarkdownTableText::stripInlineMarkdown)
            val filled = samples.filter { it.isNotEmpty() }
            val isPath = filled.isNotEmpty() && filled.count(MarkdownTableText::isPathLike) * 2 >= filled.size
            paths.add(isPath)
            val perChar = if (isPath) maxOf(7.2, fontSize * 0.54) else maxOf(6.8, fontSize * 0.48)
            val width: (String) -> Double = measure ?: { it.graphemeCount() * perChar }
            // An estimate keeps a little headroom; a measured width only rounds up.
            val headroom = if (isPath) 0.0 else if (measure == null) 6.0 else 2.0
            val text = samples.maxOfOrNull(width) ?: 0.0
            val word = samples.flatMap { sample -> sample.split(WHITESPACE).filter { it.isNotEmpty() }.map(width) }.maxOrNull() ?: 0.0
            val range = if (isPath) bounds.path else bounds.prose
            val natural = minOf(range.endInclusive, maxOf(range.start, text + bounds.cellPadding + headroom))
            widths.add(natural)
            // One very long word may break rather than push the whole table into sideways scrolling.
            val wordFloor = minOf(word + bounds.cellPadding + headroom, range.endInclusive / 2)
            minimums.add(if (isPath) natural else minOf(natural, maxOf(range.start, wordFloor)))
        }
        pathColumns = paths
        naturalWidths = widths
        naturalTotal = widths.sum()
        minimumWidths = minimums
    }

    /**
     * Widths that fill [containerWidth] exactly: spare width shared out as in [resolvedWidths], or a
     * shortfall taken from each column in proportion to how far it can shrink toward its minimum.
     * Null when even the minimums do not fit, and the table has to scroll sideways.
     */
    public fun fittedWidths(containerWidth: Double): List<Double>? {
        if (containerWidth <= 0 || naturalWidths.isEmpty()) return null
        val usable = containerWidth - 2
        if (naturalTotal <= usable) return resolvedWidths(containerWidth)
        val minimumTotal = minimumWidths.sum()
        if (minimumTotal > usable) return null
        val slack = naturalTotal - minimumTotal
        if (slack <= 0) return minimumWidths
        val keep = (usable - minimumTotal) / slack
        return naturalWidths.zip(minimumWidths).map { (natural, minimum) -> minimum + (natural - minimum) * keep }
    }

    public fun isPath(column: Int): Boolean = pathColumns.getOrElse(column) { false }

    public fun needsHorizontalScroll(containerWidth: Double): Boolean {
        if (containerWidth <= 0) return false
        return naturalTotal > containerWidth - 2
    }

    /**
     * The widths to draw at: natural when the table scrolls, else the spare width shared out over the
     * prose columns in proportion to their natural width (path columns keep theirs).
     */
    public fun resolvedWidths(containerWidth: Double): List<Double> {
        if (naturalWidths.isEmpty()) return emptyList()
        val usable = maxOf(0.0, containerWidth - 2)
        if (usable <= naturalTotal) return naturalWidths
        val extra = usable - naturalTotal
        val flexibleTotal = naturalWidths.zip(pathColumns).filter { !it.second }.sumOf { it.first }
        if (flexibleTotal <= 0) return naturalWidths
        return naturalWidths.zip(pathColumns).map { (width, isPath) -> if (isPath) width else width + extra * (width / flexibleTotal) }
    }
}

/** What a table cell's text is, read without rendering it. */
public object MarkdownTableText {
    private const val INLINE_MARKERS = "*_`[]()"
    private val linkPattern = Regex("""\[([^\]]*)\]\([^)]*\)""")
    private val fileName = Regex("[A-Za-z0-9_-]+")

    /** A link cell must reach the prose renderer: a plain path column would print label and destination. */
    public fun containsLink(text: String): Boolean = linkPattern.containsMatchIn(text)

    /** Visible text of a cell: a link contributes its label, never its destination. */
    public fun stripInlineMarkdown(text: String): String =
        text.replace(linkPattern) { it.groupValues[1] }.filter { it !in INLINE_MARKERS }.trimSpacesAndBreaks()

    public fun isPathLike(text: String): Boolean {
        if (text.isEmpty()) return false
        if (text.contains('/') || text.contains('\\')) return hasPathShape(text)
        if (text.contains(' ')) return false
        val count = text.graphemeCount()
        if (count < 4 || count > 96) return false
        val parts = text.split(".")
        if (parts.size < 2) return false
        val ext = parts.last()
        if (ext.isEmpty() || ext.graphemeCount() > 8) return false
        val name = parts.dropLast(1).joinToString(".")
        return name.isNotEmpty() && fileName.matches(name) && fileName.matches(ext)
    }

    /**
     * A slash alone is not a path ("and/or", "24/7", "N/A"): it takes a root marker, three segments or
     * a file extension, and some letters.
     */
    private fun hasPathShape(text: String): Boolean {
        if (text.contains(" / ")) return false
        val segments = text.split('/', '\\').filter { it.isNotEmpty() }
        if (!text.any { it.isLetter() } || segments.isEmpty()) return false
        if (text.startsWith("/") || text.startsWith("~") || text.startsWith("./") || text.startsWith("../")) return true
        if (segments.size >= 3) return true
        if (segments.size != 2) return false
        val last = segments.last()
        val dot = last.lastIndexOf('.')
        if (dot <= 0) return false
        val ext = last.substring(dot + 1)
        return ext.isNotEmpty() && ext.graphemeCount() <= 8 && ext.all { it.code < 128 && it.isLetterOrDigit() }
    }
}
