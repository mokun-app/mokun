package app.mokun.companion.automations

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions

/** Entry point of this page, opened over the main screen; the shell draws the bar above it and [onBack] closes it. */
@Composable
fun AutomationsPage(host: HostHandle, shell: ShellActions, onBack: () -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize().testTag("AutomationsPage"))
}
