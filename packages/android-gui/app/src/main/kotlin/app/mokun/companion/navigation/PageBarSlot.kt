package app.mokun.companion.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/**
 * What a page puts at the end of its own bar. The frame that draws the bar reads [content] in its `actions`
 * slot; the page fills it while it is on screen and empties it when it leaves.
 */
class PageBarSlot {
    var content: (@Composable () -> Unit)? by mutableStateOf(null)
}
