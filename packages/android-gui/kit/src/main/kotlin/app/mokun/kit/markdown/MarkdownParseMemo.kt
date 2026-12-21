package app.mokun.kit.markdown

/**
 * Holds the last parse of one view's text: the same text is never parsed twice, and a streaming
 * answer re-parses only from the start of the block before its last one. One entry, bounded by
 * construction.
 */
public class MarkdownParseMemo {
    private var normalized = ""
    private var parsed = MarkdownParsed()

    /** How many parses started from the first line, a test's measure of the saving. */
    public var fullParses: Int = 0
        private set

    public fun blocks(text: String): List<MarkdownBlock> {
        val next = MarkdownParser.normalize(text)
        if (next == normalized) return parsed.blocks
        val nextLines = next.split("\n")
        // A grown tail can change kind and join the block before it (a paragraph "2" becoming item 2 of
        // the list above), so the re-parse starts one block earlier than the last.
        val kept = maxOf(0, parsed.blocks.size - 2)
        if (normalized.isNotEmpty() && next.startsWith(normalized) && kept in parsed.startLines.indices &&
            parsed.startLines[kept] < nextLines.size
        ) {
            val resume = parsed.startLines[kept]
            val tail = MarkdownParser.parseLines(nextLines.subList(resume, nextLines.size))
            parsed = MarkdownParsed(
                parsed.blocks.take(kept) + tail.blocks,
                parsed.startLines.take(kept) + tail.startLines.map { it + resume },
            )
        } else {
            fullParses++
            parsed = MarkdownParser.parseLines(nextLines)
        }
        normalized = next
        return parsed.blocks
    }
}
