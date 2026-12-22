package app.mokun.design.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.TouchTarget

/** The arrow in a circle that sends a line of text; quiet until there is something to send. [label] is what it says to a screen reader. */
@Composable
fun SendCircle(label: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val colors = MokunTheme.colors
    Box(
        modifier.size(TouchTarget).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(CIRCLE).background(if (enabled) colors.accentFill else colors.inkMuted, CircleShape), contentAlignment = Alignment.Center) {
            MokunIcon(AppGlyphs.ArrowUp, null, size = IconSize.control, tint = if (enabled) colors.onAccent else colors.windowBackground)
        }
    }
}

private val CIRCLE = 36.dp
