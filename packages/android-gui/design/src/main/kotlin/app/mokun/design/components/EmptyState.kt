package app.mokun.design.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** What a page with nothing on it says: a glyph, one title, optionally one sentence and the next step. */
@Composable
fun EmptyState(
    title: String,
    glyph: Int,
    modifier: Modifier = Modifier,
    message: String? = null,
    action: (@Composable () -> Unit)? = null,
) {
    val colors = MokunTheme.colors
    Column(
        modifier.padding(horizontal = Space.s32, vertical = Space.s24),
        verticalArrangement = Arrangement.spacedBy(Space.s8, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        MokunIcon(glyph, null, size = IconSize.display, tint = colors.inkMuted)
        Text(title, style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold), textAlign = TextAlign.Center)
        if (message != null) {
            Text(message, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary), textAlign = TextAlign.Center)
        }
        if (action != null) {
            Column(Modifier.padding(top = Space.s8), horizontalAlignment = Alignment.CenterHorizontally) { action() }
        }
    }
}
