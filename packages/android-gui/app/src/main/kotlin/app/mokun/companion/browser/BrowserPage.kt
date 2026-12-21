package app.mokun.companion.browser

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions

/** Entry point of the chat's browser view, full screen over the chat; [onBack] closes it. */
@Composable
fun BrowserPage(chat: ChatHandle, shell: ShellActions, onBack: () -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize().testTag("BrowserPage"))
}
