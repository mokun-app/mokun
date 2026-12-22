package app.mokun.companion.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** A dot and the connection's state in words, under the name of a computer. */
@Composable
internal fun ConnectionStatusLine(link: LinkStatus, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    val dot = when (link) {
        LinkStatus.Connected -> colors.success
        LinkStatus.Connecting -> colors.warning
        LinkStatus.NotConnected -> colors.danger
    }
    val text = stringResource(
        when (link) {
            LinkStatus.Connected -> R.string.settings_link_connected
            LinkStatus.Connecting -> R.string.settings_link_connecting
            LinkStatus.NotConnected -> R.string.settings_link_not_connected
        },
    )
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s6)) {
        Row(Modifier.size(IconSize.statusDot).background(dot, CircleShape)) {}
        Text(text, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary), maxLines = 2)
    }
}
