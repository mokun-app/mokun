package app.mokun.companion.automations

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import app.mokun.design.icons.MokunIcon
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.TouchTarget

/** An icon-only control of 48 dp whose accessible name is [description]. */
@Composable
internal fun IconAction(glyph: Int, description: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Box(
        modifier.size(TouchTarget).clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) { MokunIcon(glyph, null, size = IconSize.large) }
}
