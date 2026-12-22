package app.mokun.companion.chat.markdown

import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics

/** What a screen reader offers on every block of the text around it: a message's long-press menu, one by one. */
internal val LocalReadingActions = compositionLocalOf<List<CustomAccessibilityAction>> { emptyList() }

/** One stop of a screen reader: a paragraph, a list item, a table row. */
internal fun Modifier.readingStop(): Modifier = composed {
    val offered = LocalReadingActions.current
    semantics(mergeDescendants = true) { if (offered.isNotEmpty()) customActions = offered }
}
