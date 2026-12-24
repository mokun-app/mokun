package app.mokun.kit.markdown

/**
 * An answer's citation markers as links. The runtime writes each marker as the turn-wide `[n]` and
 * carries the sources it indexes, so source `n` is `urls[n - 1]`. A marker becomes `[n](<url>)`.
 */
public object CitationMarkers {
    /** A standalone `[n]` / `[Sn]` (1-99): not after a word character or `[`, not already a link. */
    public const val PATTERN: String = """(?<![\w\[])\[(?:S)?([1-9][0-9]?)\](?!\()"""

    private val regex = unicodeRegex(PATTERN)

    public fun link(number: Int, url: String): String = "[$number](<$url>)"

    /**
     * Every marker whose source has a URL becomes its link; the rest stay as written. A null URL is a
     * source the reader cannot open. Fenced blocks and inline code spans keep their text.
     */
    public fun linked(text: String, urls: List<String?>): String {
        if (urls.isEmpty() || !text.contains('[')) return text
        var open: MarkdownFence? = null
        return text.split("\n").joinToString("\n") { line ->
            val trimmed = line.trimStart(' ')
            val opening = open
            if (opening != null) {
                if (MarkdownFence.of(trimmed)?.closes(opening) == true) open = null
                line
            } else if (MarkdownFence.opening(trimmed).also { open = it } != null) {
                line
            } else {
                line.split("`").withIndex().joinToString("`") { (index, part) ->
                    if (index % 2 == 0) linkedProse(part, urls) else part
                }
            }
        }
    }

    private fun linkedProse(text: String, urls: List<String?>): String {
        if (!text.contains('[')) return text
        val output = StringBuilder(text)
        for (match in regex.findAll(text).toList().asReversed()) {
            val number = match.groupValues[1].toInt()
            val url = urls.getOrNull(number - 1) ?: continue
            output.replace(match.range.first, match.range.last + 1, link(number, url))
        }
        return output.toString()
    }
}
