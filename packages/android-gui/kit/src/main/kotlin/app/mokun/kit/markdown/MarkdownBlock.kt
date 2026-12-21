package app.mokun.kit.markdown

public data class MarkdownListItem(
    /** 0 for a top-level item, one more per level of indentation. */
    val depth: Int,
    /** The source number of an ordered item; null for a bullet. */
    val number: Long?,
    /** The item's text; continuation lines are joined with newlines. */
    val text: String,
)

/** The block model of a chat answer. */
public sealed interface MarkdownBlock {
    public data class Heading(val level: Int, val text: String) : MarkdownBlock
    public data class Prose(val text: String) : MarkdownBlock
    public data class ListBlock(val items: List<MarkdownListItem>) : MarkdownBlock
    public data class Code(val lang: String, val code: String) : MarkdownBlock
    public data class Mermaid(val code: String) : MarkdownBlock
    public data class Math(val code: String) : MarkdownBlock
    public data class Blockquote(val text: String) : MarkdownBlock
    public data object Rule : MarkdownBlock
    public data class Table(val headers: List<String>, val rows: List<List<String>>) : MarkdownBlock

    /** `![alt](url)`: its own block, split out of the paragraph around it. */
    public data class Image(val alt: String, val url: String) : MarkdownBlock
}

/** Blocks plus the line each one starts at, so a later parse can resume from the last block. */
public data class MarkdownParsed(
    val blocks: List<MarkdownBlock> = emptyList(),
    val startLines: List<Int> = emptyList(),
)
