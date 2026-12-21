package app.mokun.design.icons

import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.Box
import app.mokun.design.theme.MokunTheme
import app.mokun.design.theme.PhosphorFamily

/** A Phosphor glyph by codepoint; `description` is the accessible name, null for a decorative one. */
@Composable
public fun MokunIcon(
    codePoint: Int,
    description: String?,
    modifier: Modifier = Modifier,
    size: Dp = 20.dp,
    tint: Color = MokunTheme.colors.ink,
) {
    val semantic = if (description == null) modifier else modifier.semantics { contentDescription = description }
    Box(semantic.size(size), contentAlignment = Alignment.Center) {
        Text(
            text = String(Character.toChars(codePoint)),
            style = TextStyle(fontFamily = PhosphorFamily, fontSize = size.value.sp, color = tint),
        )
    }
}

/** The icon of a contract action (`contracts/ui-actions.json`), in its pressed state when `on`. */
@Composable
public fun ActionIcon(actionId: String, on: Boolean = false, modifier: Modifier = Modifier, size: Dp = 20.dp) {
    val spec = requireNotNull(UiActionTable[actionId]) { "unknown action $actionId" }
    val state = if (on) spec.on ?: spec.rest else spec.rest
    MokunIcon(state.codePoint, state.label, modifier, size)
}

/** The icon of an icon-only concept (close, more, back). */
@Composable
public fun GlyphIcon(glyphId: String, description: String?, modifier: Modifier = Modifier, size: Dp = 20.dp) {
    MokunIcon(requireNotNull(UiGlyphTable[glyphId]) { "unknown glyph $glyphId" }, description, modifier, size)
}
