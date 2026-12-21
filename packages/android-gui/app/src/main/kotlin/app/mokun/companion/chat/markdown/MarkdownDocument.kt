package app.mokun.companion.chat.markdown

import androidx.compose.runtime.Immutable
import app.mokun.kit.markdown.MarkdownBlock
import app.mokun.kit.markdown.MarkdownListItem
import app.mokun.kit.markdown.MarkdownParseMemo

/** A block with its inline text already read: what a block composable draws, and all it compares. */
@Immutable
internal sealed interface RenderBlock {
    @Immutable
    data class Heading(val level: Int, val text: InlineText) : RenderBlock

    @Immutable
    data class Prose(val text: InlineText) : RenderBlock

    @Immutable
    data class Item(val depth: Int, val number: Long?, val text: InlineText)

    @Immutable
    data class ListBlock(val items: List<Item>) : RenderBlock

    @Immutable
    data class Quote(val text: InlineText) : RenderBlock

    @Immutable
    data class Table(val headers: List<InlineText>, val rows: List<List<InlineText>>, val source: MarkdownBlock.Table) : RenderBlock

    @Immutable
    data class Plain(val block: MarkdownBlock) : RenderBlock
}

/**
 * One answer's blocks across its growth. Only the blocks the block parser read again are read again for
 * their inline text: a block equal to the one before is the same object, so the screen draws nothing new for it.
 */
internal class MarkdownDocument(private val cache: InlineCache = InlineCache()) {
    private val memo = MarkdownParseMemo()
    private var previous: List<RenderBlock> = emptyList()
    private var previousSource: List<MarkdownBlock> = emptyList()

    /** Block parses that began at the first line; a growing answer keeps this at one. */
    val fullParses: Int get() = memo.fullParses

    fun blocks(text: String): List<RenderBlock> {
        val source = memo.blocks(text)
        if (source === previousSource) return previous
        val reused = HashMap<MarkdownBlock, RenderBlock>(previousSource.size)
        previousSource.forEachIndexed { index, block -> reused.putIfAbsent(block, previous[index]) }
        val next = source.map { reused[it] ?: render(it) }
        previousSource = source
        previous = next
        return next
    }

    private fun render(block: MarkdownBlock): RenderBlock = when (block) {
        is MarkdownBlock.Heading -> RenderBlock.Heading(block.level, cache.read(block.text))
        is MarkdownBlock.Prose -> RenderBlock.Prose(cache.read(block.text))
        is MarkdownBlock.ListBlock -> RenderBlock.ListBlock(block.items.map(::item))
        is MarkdownBlock.Blockquote -> RenderBlock.Quote(cache.read(block.text))
        is MarkdownBlock.Table -> RenderBlock.Table(
            block.headers.map(cache::read), block.rows.map { row -> row.map(cache::read) }, block,
        )
        else -> RenderBlock.Plain(block)
    }

    private fun item(item: MarkdownListItem) = RenderBlock.Item(item.depth, item.number, cache.read(item.text))
}
