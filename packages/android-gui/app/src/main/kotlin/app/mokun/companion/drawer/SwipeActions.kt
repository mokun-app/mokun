package app.mokun.companion.drawer

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chats.ChatRowAction
import app.mokun.companion.chats.ChatRowPolicy
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space

/**
 * A row's swipe: right runs the first leading action (pin), left the first trailing one (archive or restore),
 * and the row springs back. Delete is only in the menu, where it asks. A row with no actions does not swipe.
 */
@Composable
fun SwipeActions(session: SessionSummary, callbacks: ChatRowCallbacks, modifier: Modifier, content: @Composable () -> Unit) {
    val leading = ChatRowPolicy.leadingSwipe(session).firstOrNull()
    val trailing = ChatRowPolicy.trailingSwipe(session).firstOrNull()
    if (leading == null && trailing == null) {
        Box(modifier) { content() }
        return
    }
    val state = rememberSwipeToDismissBoxState(
        confirmValueChange = { value ->
            when (value) {
                SwipeToDismissBoxValue.StartToEnd -> leading?.let { callbacks.perform(it, session) }
                SwipeToDismissBoxValue.EndToStart -> trailing?.let { callbacks.perform(it, session) }
                SwipeToDismissBoxValue.Settled -> Unit
            }
            false
        },
    )
    SwipeToDismissBox(
        state = state,
        modifier = modifier,
        enableDismissFromStartToEnd = leading != null,
        enableDismissFromEndToStart = trailing != null,
        backgroundContent = { SwipeBackground(state.dismissDirection, leading, trailing) },
        content = { Box(Modifier.background(MokunTheme.colors.sidebarBackground)) { content() } },
    )
}

@Composable
private fun SwipeBackground(direction: SwipeToDismissBoxValue, leading: ChatRowAction?, trailing: ChatRowAction?) {
    val colors = MokunTheme.colors
    val action = if (direction == SwipeToDismissBoxValue.StartToEnd) leading else trailing
    Box(
        Modifier.fillMaxSize().background(colors.accentFill).padding(horizontal = Space.s24),
        contentAlignment = if (direction == SwipeToDismissBoxValue.StartToEnd) Alignment.CenterStart else Alignment.CenterEnd,
    ) {
        if (action != null && direction != SwipeToDismissBoxValue.Settled) {
            MokunIcon(if (action == ChatRowAction.Pin || action == ChatRowAction.Unpin) AppGlyphs.Pin else AppGlyphs.Archive, null, size = IconSize.large, tint = colors.onAccent)
        }
    }
}
