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
import androidx.compose.ui.graphics.Color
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
    val text = stringResource(link.label)
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s6)) {
        Row(Modifier.size(IconSize.statusDot).background(link.dot, CircleShape)) {}
        Text(text, style = MokunText.chrome(TypeSize.label, color = MokunTheme.colors.inkSecondary), maxLines = 2)
    }
}

/** The connection as the color of its dot. */
internal val LinkStatus.dot: Color
    @Composable get() = when (this) {
        LinkStatus.Connected -> MokunTheme.colors.success
        LinkStatus.Connecting -> MokunTheme.colors.warning
        LinkStatus.NotConnected -> MokunTheme.colors.danger
    }

/** The connection in words, for the line and for a screen reader where only a dot is drawn. */
internal val LinkStatus.label: Int
    get() = when (this) {
        LinkStatus.Connected -> R.string.settings_link_connected
        LinkStatus.Connecting -> R.string.settings_link_connecting
        LinkStatus.NotConnected -> R.string.settings_link_not_connected
    }
