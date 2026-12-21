package app.mokun.companion.hosts

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import app.mokun.companion.shell.ConnectionBanner
import app.mokun.companion.shell.ConnectionBannerView
import app.mokun.companion.shell.StopAction

/** A stop that only an action ends (pairing, certificate, local network) takes the whole screen. */
@Composable
fun StoppedScreen(banner: ConnectionBanner, onAction: (StopAction) -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) { ConnectionBannerView(banner, onAction) }
}
