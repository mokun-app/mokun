package app.mokun.companion.chat.asks

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Constraints
import app.mokun.design.tokens.Space

/**
 * The answers of an ask: the first one at the start, the others at the end. When they do not fit side by side,
 * the ones between the first and the last get a line of their own above, so a remembered answer is never cut
 * short of what it would allow.
 */
@Composable
internal fun AnswerRow(content: @Composable () -> Unit) {
    Layout(content, Modifier.fillMaxWidth()) { measurables, constraints ->
        val gap = Space.s8.roundToPx()
        val width = constraints.maxWidth
        val fits = measurables.sumOf { it.maxIntrinsicWidth(Constraints.Infinity) } + gap * (measurables.size - 1) <= width
        val between = if (fits) emptyList() else measurables.drop(1).dropLast(1)
        val above = between.map { it.measure(Constraints.fixedWidth(width)) }
        val row = (measurables - between.toSet()).map { it.measure(Constraints(maxWidth = width)) }
        val rowTop = above.sumOf { it.height + gap }
        val rowHeight = row.maxOfOrNull { it.height } ?: 0
        layout(width, rowTop + rowHeight) {
            var top = 0
            above.forEach { it.placeRelative(0, top); top += it.height + gap }
            row.firstOrNull()?.let { it.placeRelative(0, rowTop + (rowHeight - it.height) / 2) }
            var end = width
            row.drop(1).asReversed().forEach { end -= it.width; it.placeRelative(end, rowTop + (rowHeight - it.height) / 2); end -= gap }
        }
    }
}
