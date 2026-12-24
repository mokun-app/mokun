package app.mokun.kit.markdown

/**
 * A fence line of an answer: a run of at least three backticks or tildes and what follows it. The
 * caller removes the line's indentation first.
 */
internal class MarkdownFence private constructor(val marker: Char, val length: Int, val info: String) {
    /** Shorter runs, the other character and lines with an info string are content of [opening]. */
    fun closes(opening: MarkdownFence): Boolean =
        marker == opening.marker && length >= opening.length && info.isBlank()

    companion object {
        fun of(line: String): MarkdownFence? {
            val marker = line.firstOrNull()?.takeIf { it == '`' || it == '~' } ?: return null
            val length = line.takeWhile { it == marker }.length
            return if (length >= 3) MarkdownFence(marker, length, line.substring(length)) else null
        }

        /** The line as an opening fence; a backtick run whose info string holds a backtick is inline code. */
        fun opening(line: String): MarkdownFence? = of(line)?.takeUnless { it.marker == '`' && '`' in it.info }
    }
}
