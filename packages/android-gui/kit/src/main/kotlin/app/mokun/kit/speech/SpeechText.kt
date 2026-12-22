package app.mokun.kit.speech

import app.mokun.kit.markdown.MarkdownBlock
import app.mokun.kit.markdown.MarkdownParser
import java.text.BreakIterator
import java.util.Locale

/** What a voice reads of a chat answer: the prose without its markup, split into sentences. */
public object SpeechText {
    /**
     * The speakable text of a Markdown answer. Code, formulas and diagrams are left out (read out, they
     * are noise); a link keeps its words and loses its address. Every block ends in a sentence end, so
     * the voice pauses between a heading, a list item and the paragraph after it.
     */
    public fun fromMarkdown(markdown: String): String {
        val parts = MarkdownParser.parse(markdown).flatMap { block -> spoken(block) }
        return parts.joinToString("\n")
    }

    /** The sentences of [text] in reading order, trimmed; [languageTag] picks the break rules (null: the device's). */
    public fun sentences(text: String, languageTag: String? = null): List<String> {
        if (text.isBlank()) return emptyList()
        val locale = languageTag?.let(Locale::forLanguageTag) ?: Locale.getDefault()
        val iterator = BreakIterator.getSentenceInstance(locale)
        val out = mutableListOf<String>()
        for (line in text.split("\n")) {
            if (line.isBlank()) continue
            iterator.setText(line)
            var start = iterator.first()
            var end = iterator.next()
            while (end != BreakIterator.DONE) {
                line.substring(start, end).trim().takeIf { it.isNotEmpty() }?.let(out::add)
                start = end
                end = iterator.next()
            }
        }
        return out
    }

    private fun spoken(block: MarkdownBlock): List<String> = when (block) {
        is MarkdownBlock.Heading -> listOf(ended(InlineMarkup.plain(block.text)))
        is MarkdownBlock.Prose -> listOf(InlineMarkup.plain(block.text))
        is MarkdownBlock.Blockquote -> listOf(InlineMarkup.plain(block.text))
        is MarkdownBlock.ListBlock -> block.items.map { ended(InlineMarkup.plain(it.text)) }
        is MarkdownBlock.Table -> block.rows.map { row -> ended(row.joinToString(", ") { InlineMarkup.plain(it) }) }
        is MarkdownBlock.Image -> listOf(ended(InlineMarkup.plain(block.alt)))
        is MarkdownBlock.Code, is MarkdownBlock.Math, is MarkdownBlock.Mermaid, MarkdownBlock.Rule -> emptyList()
    }.filter { it.isNotBlank() }

    /** A line that is no sentence by itself (a heading, an item) gets a full stop unless it already ends one. */
    private fun ended(line: String): String {
        val last = line.trimEnd().lastOrNull() ?: return line
        return if (isSentenceEnd(last)) line else "$line."
    }

    private fun isSentenceEnd(c: Char): Boolean = c in ".!?…。！？؟"
}
