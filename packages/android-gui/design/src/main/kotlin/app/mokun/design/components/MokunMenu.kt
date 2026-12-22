package app.mokun.design.components

import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** The app's menu: a rounded panel that opens at its control. */
@Composable
fun MokunMenu(expanded: Boolean, onDismiss: () -> Unit, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    DropdownMenu(
        expanded, onDismiss, modifier.defaultMinSize(minWidth = 220.dp).padding(horizontal = Space.s4),
        shape = RoundedCornerShape(Radius.group), containerColor = MokunTheme.colors.panelBackground, content = content,
    )
}

/** One entry. [selected] marks the current one of a choice; [destructive] is the red kind. */
@Composable
fun MokunMenuItem(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    glyph: Int? = null,
    selected: Boolean? = null,
    destructive: Boolean = false,
    enabled: Boolean = true,
) {
    val colors = MokunTheme.colors
    val ink = if (destructive) colors.danger else colors.ink
    DropdownMenuItem(
        text = { Text(label, style = MokunText.chrome(TypeSize.body, color = ink), maxLines = 1, overflow = TextOverflow.Ellipsis) },
        onClick = onClick,
        modifier = modifier.semantics { if (selected != null) this.selected = selected },
        leadingIcon = if (glyph == null && selected == null) null else ({ if (glyph != null) MokunIcon(glyph, null, size = IconSize.prominent, tint = ink) }),
        enabled = enabled,
        contentPadding = PaddingValues(horizontal = Space.s20),
    )
}
