package app.mokun.kit.markdown

/**
 * The images of a markdown paragraph: `![alt](src "title")`, also wrapped in a link
 * (`[![alt](src)](href)`), split out of the prose around them so each one is its own block.
 */
public object MarkdownProseMedia {
    public sealed interface Segment {
        public data class Text(val text: String) : Segment
        public data class Image(val alt: String, val url: String) : Segment
    }

    private val imageRegex =
        unicodeRegex("""(?:\[(?=!\[))?!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)(?:\]\([^)\s]*\))?""")

    /** The paragraph as text and image segments in source order; one text segment when it has no image. */
    public fun split(text: String): List<Segment> {
        if (!text.contains("![")) return listOf(Segment.Text(text))
        val matches = imageRegex.findAll(text).toList()
        if (matches.isEmpty()) return listOf(Segment.Text(text))
        val result = mutableListOf<Segment>()
        var cursor = 0
        for (match in matches) {
            if (match.range.first > cursor) result.add(Segment.Text(text.substring(cursor, match.range.first)))
            result.add(Segment.Image(match.groupValues[1], match.groupValues[2]))
            cursor = match.range.last + 1
        }
        if (cursor < text.length) result.add(Segment.Text(text.substring(cursor)))
        return result
    }
}
