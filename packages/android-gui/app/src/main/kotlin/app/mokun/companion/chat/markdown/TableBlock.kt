package app.mokun.companion.chat.markdown

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.markdown.MarkdownTableLayout
import app.mokun.kit.markdown.TableColumnBounds

/**
 * A table on the phone: every row shares one width per column ([MarkdownTableLayout], narrow bounds). It
 * fits the chat first, wrapping long cells down to their longest word; only a table that cannot fit even
 * then scrolls sideways, under a fade that shows there is more.
 */
@Composable
internal fun TableBlock(table: RenderBlock.Table, env: MarkdownEnv, size: TextUnit) {
    val colors = MokunTheme.colors
    val density = LocalDensity.current
    val measurer = rememberTextMeasurer()
    val header = MokunText.chrome(TypeSize.label, FontWeight.SemiBold, colors.inkSecondary)
    val cell = MokunText.chrome(TypeSize.label)
    var containerPx by remember { mutableIntStateOf(0) }
    val layout = remember(table.source, density.fontScale, density.density) {
        MarkdownTableLayout(
            headers = table.headers.map { it.plain },
            rows = table.rows.map { row -> row.map { it.plain } },
            fontSize = TypeSize.label.value.toDouble(),
            bounds = TableColumnBounds.Narrow,
            measure = { text -> with(density) { measurer.measure(text, header).size.width.toDp().value.toDouble() } },
        )
    }
    val containerDp = with(density) { containerPx.toDp().value.toDouble() }
    val fitted = layout.fittedWidths(containerDp)
    val scrolls = fitted == null && containerPx > 0
    val widths = (fitted ?: layout.naturalWidths).map { it.dp }
    val shape = RoundedCornerShape(Radius.row)
    val inline = InlineColors(colors.accent, colors.inlineCodeFill, colors.ink)
    Box(
        Modifier.fillMaxWidth().onSizeChanged { containerPx = it.width }.clip(shape).background(colors.panelBackground).border(1.dp, colors.borderSoft, shape),
    ) {
        val grid: @Composable () -> Unit = {
            Column(Modifier.width(widths.fold(0.dp) { sum, w -> sum + w })) {
                TableRow(table.headers, widths, header.copy(), inline, env, size, Modifier.background(colors.panelMuted))
                Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
                table.rows.forEachIndexed { index, row ->
                    TableRow(row, widths, cell, inline, env, size, if (index % 2 == 1) Modifier.background(colors.chromeFill.copy(alpha = STRIPE_ALPHA)) else Modifier)
                    if (index < table.rows.lastIndex) Box(Modifier.fillMaxWidth().height(1.dp).background(colors.borderSoft))
                }
            }
        }
        if (scrolls) {
            Box(Modifier.horizontalScroll(rememberScrollState())) { grid() }
            Box(Modifier.align(Alignment.CenterEnd).width(Space.s24).fillMaxHeight().background(Brush.horizontalGradient(listOf(colors.panelBackground.copy(alpha = 0f), colors.panelBackground))))
        } else {
            grid()
        }
    }
}

@Composable
private fun TableRow(
    cells: List<InlineText>,
    widths: List<androidx.compose.ui.unit.Dp>,
    style: androidx.compose.ui.text.TextStyle,
    inline: InlineColors,
    env: MarkdownEnv,
    size: TextUnit,
    modifier: Modifier,
) {
    Row(modifier.readingStop()) {
        widths.forEachIndexed { column, width ->
            val text = cells.getOrNull(column)
            Text(
                text = text?.toAnnotated(TypeSize.label, inline, env.onLink) ?: androidx.compose.ui.text.AnnotatedString(""),
                style = style,
                modifier = Modifier.width(width).padding(horizontal = Space.s12, vertical = Space.s8),
            )
        }
    }
}

/** Opacity of the zebra stripe. @provenance design */
private const val STRIPE_ALPHA = 0.5f
