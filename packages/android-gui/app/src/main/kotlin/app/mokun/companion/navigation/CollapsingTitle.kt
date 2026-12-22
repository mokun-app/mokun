package app.mokun.companion.navigation

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.design.theme.MokunText
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import kotlin.math.roundToInt

/** How far a page's large title has gone up: it leaves before the list moves and returns once the list is back at its top. */
@Stable
class TitleCollapse : NestedScrollConnection {
    private var height by mutableFloatStateOf(0f)

    /** Pixels of the title that are gone. */
    var gone by mutableFloatStateOf(0f)
        private set

    /** The title is out of sight, so the bar names the page. */
    val collapsed: Boolean get() = height > 0f && gone >= height

    fun measured(px: Int) {
        height = px.toFloat()
        gone = gone.coerceAtMost(height)
    }

    override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset =
        if (available.y < 0) take(available.y) else Offset.Zero

    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset =
        if (available.y > 0) take(available.y) else Offset.Zero

    private fun take(dy: Float): Offset {
        val before = gone
        gone = (gone - dy).coerceIn(0f, height)
        return Offset(0f, before - gone)
    }
}

@Composable
internal fun LargeTitle(title: String, collapse: TitleCollapse) {
    Text(
        title,
        Modifier
            .clipToBounds()
            .layout { measurable, constraints ->
                val placeable = measurable.measure(constraints)
                collapse.measured(placeable.height)
                val gone = collapse.gone.roundToInt()
                layout(placeable.width, placeable.height - gone) { placeable.place(0, -gone) }
            }
            .semantics { heading() }
            .padding(start = Space.s20, end = Space.s20, top = Space.s4, bottom = Space.s8),
        style = MokunText.chrome(TypeSize.pageTitle, FontWeight.Bold), maxLines = 1, overflow = TextOverflow.Ellipsis,
    )
}
