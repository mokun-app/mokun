package app.mokun.companion.chat.markdown

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.mokun.design.theme.LocalChatTextSize
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.kit.markdown.MarkdownBlock

/**
 * Markdown as one composable per block. Only the block that changed while an answer streams is read
 * again ([MarkdownDocument]); a block equal to the one before is the same object and draws nothing new.
 */
@Composable
fun MarkdownView(
    text: String,
    env: MarkdownEnv,
    modifier: Modifier = Modifier,
    voice: MarkdownVoice = MarkdownVoice.Answer,
    size: TextUnit = LocalChatTextSize.current,
) {
    val document = remember { MarkdownDocument() }
    val blocks = document.blocks(text)
    val gap = size.value * BLOCK_GAP_RATIO
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(gap.dp)) {
        blocks.forEachIndexed { index, block -> BlockView(block, env, voice, size, key = index) }
    }
}

@Composable
private fun BlockView(block: RenderBlock, env: MarkdownEnv, voice: MarkdownVoice, size: TextUnit, key: Int) {
    val colors = MokunTheme.colors
    val thought = voice == MarkdownVoice.Thought
    val ink = if (thought) colors.railInk else colors.ink
    val inline = InlineColors(colors.accent, colors.inlineCodeFill, colors.ink)
    @Composable fun body(weight: FontWeight = FontWeight.Normal, textSize: TextUnit = size): TextStyle =
        (if (thought) MokunText.chrome(textSize, weight, ink) else MokunText.prose(textSize, weight, ink)).copy(lineHeight = textSize * LINE_RATIO)
    when (block) {
        is RenderBlock.Heading -> Text(
            remember(block, inline) { block.text.toAnnotated(size, inline, env.onLink) },
            style = (if (thought) MokunText.chrome(headingSize(block.level, size), FontWeight.SemiBold, ink) else MokunText.prose(headingSize(block.level, size), FontWeight.SemiBold, ink)),
            modifier = Modifier.padding(top = if (block.level <= 2) Space.s4 else Space.s0).semantics { heading() }.readingStop(),
        )
        is RenderBlock.Prose -> Text(remember(block, inline) { block.text.toAnnotated(size, inline, env.onLink) }, style = body(), modifier = Modifier.fillMaxWidth().readingStop())
        is RenderBlock.ListBlock -> Column(verticalArrangement = Arrangement.spacedBy((size.value * ITEM_GAP_RATIO).dp)) {
            block.items.forEach { item ->
                Row(Modifier.readingStop().padding(start = (item.depth * size.value * INDENT_RATIO).dp), horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
                    val marker = item.number?.let { "$it." } ?: if (item.depth == 0) "•" else "◦"
                    Text(marker, style = body().copy(color = colors.inkSecondary, textAlign = TextAlign.End), modifier = Modifier.widthIn(min = 16.dp))
                    Text(remember(item, inline) { item.text.toAnnotated(size, inline, env.onLink) }, style = body(), modifier = Modifier.weight(1f))
                }
            }
        }
        is RenderBlock.Quote -> Row(Modifier.readingStop().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
            Spacer(Modifier.width(3.dp).fillMaxHeight().background(colors.border))
            Text(remember(block, inline) { block.text.toAnnotated(size, inline, env.onLink) }, style = body().copy(color = colors.inkSecondary, fontStyle = FontStyle.Italic))
        }
        is RenderBlock.Table -> TableBlock(block, env, size)
        is RenderBlock.Plain -> PlainBlock(block.block, env, size)
    }
}

@Composable
private fun PlainBlock(block: MarkdownBlock, env: MarkdownEnv, size: TextUnit) {
    when (block) {
        is MarkdownBlock.Code -> CodeBlock(block.lang, block.code, size = size)
        is MarkdownBlock.Mermaid -> DiagramBlock(DiagramKind.Mermaid, block.code)
        is MarkdownBlock.Math -> DiagramBlock(DiagramKind.Math, block.code)
        MarkdownBlock.Rule -> Spacer(Modifier.fillMaxWidth().height(1.dp).background(MokunTheme.colors.borderSoft))
        is MarkdownBlock.Image -> ImageBlock(block.alt, block.url, env)
        else -> Unit
    }
}

private fun headingSize(level: Int, base: TextUnit): TextUnit = when (level) {
    1 -> (base.value + 7).sp
    2 -> (base.value + 4).sp
    3 -> (base.value + 2).sp
    else -> (base.value + 1).sp
}

/** Gap between blocks over the prose size. @provenance design */
private const val BLOCK_GAP_RATIO = 0.75f

/** List indent per depth over the prose size. @provenance design */
private const val INDENT_RATIO = 1.4f

/** Gap between list items over the prose size. @provenance design */
private const val ITEM_GAP_RATIO = 0.3f

/** Line height over the prose size: the face's own leading plus 0.3 em between lines, as the iPhone sets it. @provenance design */
private const val LINE_RATIO = 1.45f
