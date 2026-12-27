package app.mokun.companion.chat.markdown

import androidx.compose.runtime.Immutable
import app.mokun.kit.policy.AppOpenRoute
import org.commonmark.ext.gfm.strikethrough.Strikethrough
import org.commonmark.ext.gfm.strikethrough.StrikethroughExtension
import org.commonmark.node.AbstractVisitor
import org.commonmark.node.Code
import org.commonmark.node.Emphasis
import org.commonmark.node.HardLineBreak
import org.commonmark.node.HtmlInline
import org.commonmark.node.Image
import org.commonmark.node.Link
import org.commonmark.node.Node
import org.commonmark.node.Paragraph
import org.commonmark.node.SoftLineBreak
import org.commonmark.node.StrongEmphasis
import org.commonmark.node.Text
import org.commonmark.parser.Parser

/** One styled stretch of inline text; the composable turns it into an `AnnotatedString`. */
@Immutable
internal data class InlineRun(
    val text: String,
    val bold: Boolean = false,
    val italic: Boolean = false,
    val code: Boolean = false,
    val strike: Boolean = false,
    val link: String? = null,
) {
    /** A link whose words are only a source number (`CitationMarkers`): drawn small and raised. */
    val isCitation: Boolean get() = link != null && isCitationNumber(text)
}

private const val MAX_CITATION_DIGITS = 2

private fun isCitationNumber(text: String): Boolean = text.isNotEmpty() && text.length <= MAX_CITATION_DIGITS && text.all { it.isDigit() }

/** The inline reading of one block's text. */
@Immutable
internal data class InlineText(val runs: List<InlineRun>) {
    val plain: String get() = runs.joinToString("") { it.text }
}

/**
 * Inline bold, italic, code, strike-through and links over commonmark. A line break stays a line break
 * and a block construct inside the text (a block already told apart by `:kit`) stays literal.
 */
internal object InlineMarkdown {
    private val parser: Parser = Parser.builder().extensions(listOf(StrikethroughExtension.create())).build()

    /** How many texts were really parsed; a test's measure of the saving. */
    @Volatile
    var parses: Int = 0
        private set

    fun parse(text: String): InlineText {
        parses++
        if (text.isEmpty()) return InlineText(emptyList())
        val document = parser.parse(text)
        val blocks = generateSequence(document.firstChild) { it.next }.toList()
        if (blocks.isEmpty() || blocks.any { it !is Paragraph }) return InlineText(listOf(InlineRun(text)))
        val runs = ArrayList<InlineRun>()
        blocks.forEachIndexed { index, paragraph ->
            if (index > 0) runs += InlineRun("\n\n")
            paragraph.accept(Collector(runs))
        }
        return InlineText(merged(runs))
    }

    private fun merged(runs: List<InlineRun>): List<InlineRun> {
        val out = ArrayList<InlineRun>(runs.size)
        for (run in runs) {
            val last = out.lastOrNull()
            if (last != null && last.copy(text = "") == run.copy(text = "") && !run.code && run.link == null) {
                out[out.lastIndex] = last.copy(text = last.text + run.text)
            } else {
                out += run
            }
        }
        return out
    }

    private class Collector(private val runs: MutableList<InlineRun>) : AbstractVisitor() {
        private var bold = false
        private var italic = false
        private var strike = false
        private var link: String? = null

        private fun add(text: String, code: Boolean = false) {
            runs += InlineRun(text, bold, italic, code, strike, link)
        }

        override fun visit(text: Text) = add(text.literal)

        override fun visit(code: Code) = add(code.literal, code = true)

        override fun visit(softLineBreak: SoftLineBreak) = add("\n")

        override fun visit(hardLineBreak: HardLineBreak) = add("\n")

        override fun visit(htmlInline: HtmlInline) = add(htmlInline.literal)

        override fun visit(image: Image) {
            // A picture inside prose is its own block; one that reaches here shows its words.
            add((image.firstChild as? Text)?.literal ?: image.title.orEmpty())
        }

        override fun visit(emphasis: Emphasis) = styled(emphasis) { italic = it }

        override fun visit(strong: StrongEmphasis) = styled(strong) { bold = it }

        override fun visit(link: Link) {
            val before = this.link
            val from = runs.size
            this.link = link.destination
            visitChildren(link)
            this.link = before
            dropIfDead(from, link.destination, before)
        }

        /** A link the phone cannot open reads as its words; a source number keeps its brackets. */
        private fun dropIfDead(from: Int, destination: String, outer: String?) {
            val added = runs.subList(from, runs.size)
            val label = added.joinToString("") { it.text }
            val isNumber = isCitationNumber(label)
            if (AppOpenRoute.opensOnPhone(destination, isNumber)) return
            if (isNumber) {
                val plain = added.first().copy(text = "[$label]", link = outer)
                added.clear()
                added.add(plain)
            } else {
                added.replaceAll { it.copy(link = outer) }
            }
        }

        override fun visit(customNode: org.commonmark.node.CustomNode) {
            if (customNode is Strikethrough) styled(customNode) { strike = it } else visitChildren(customNode)
        }

        private fun styled(node: Node, set: (Boolean) -> Unit) {
            set(true)
            visitChildren(node)
            set(false)
        }
    }
}
