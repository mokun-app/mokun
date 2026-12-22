package app.mokun.design.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.mokun.design.haptics.Haptic
import app.mokun.design.haptics.LocalHaptics
import app.mokun.design.icons.MokunIcon
import app.mokun.design.motion.LocalReducedMotion
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.MotionTokens
import app.mokun.design.tokens.Opacity
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** How a button is drawn; one shape and one press feel for all of them. */
enum class ButtonLook { Prominent, Bordered, Quiet, Destructive }

/** The app's button: at least 48 dp, a press that gives by [MotionTokens.PressScale] unless animations are removed. [spoken] is what a screen reader says in place of [text]. */
@Composable
fun MokunButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    look: ButtonLook = ButtonLook.Prominent,
    enabled: Boolean = true,
    glyph: Int? = null,
    spoken: String? = null,
) {
    val colors = MokunTheme.colors
    val source = remember { MutableInteractionSource() }
    val pressed = source.collectIsPressedAsState().value
    val reduced = LocalReducedMotion.current
    val scale = animateFloatAsState(
        if (pressed && !reduced) MotionTokens.PressScale else 1f,
        tween(MotionTokens.quick.durationMs),
        label = "press",
    ).value
    val haptics = LocalHaptics.current
    val shape = RoundedCornerShape(Radius.control)
    val (fill, ink, stroke) = when (look) {
        ButtonLook.Prominent -> Triple(Brush.verticalGradient(listOf(Color(colors.roles.accentFillTop), Color(colors.roles.accentFillBottom))), colors.onAccent, null)
        ButtonLook.Bordered -> Triple(SolidColor(colors.chromeFill), colors.ink, colors.borderSoft)
        ButtonLook.Quiet -> Triple(null, colors.ink, null)
        ButtonLook.Destructive -> Triple(SolidColor(colors.chromeFill), colors.danger, colors.borderSoft)
    }
    Row(
        modifier
            .defaultMinSize(minWidth = TouchTarget, minHeight = TouchTarget)
            .scale(scale)
            .alpha(if (enabled) 1f else Opacity.faint)
            .clip(shape)
            .let { if (fill != null) it.background(fill, shape) else it }
            .let { if (stroke != null) it.border(BorderStroke(1.dp, stroke), shape) else it }
            .clickable(source, null, enabled = enabled, role = Role.Button) {
                haptics.perform(Haptic.Tap)
                onClick()
            }
            .let { if (spoken != null) it.clearAndSetSemantics { contentDescription = spoken } else it }
            .padding(horizontal = Space.s16, vertical = Space.s10),
        horizontalArrangement = Arrangement.spacedBy(Space.s8, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (glyph != null) MokunIcon(glyph, null, size = IconSize.large, tint = ink)
        Text(text, style = MokunText.chrome(TypeSize.body, FontWeight.SemiBold, ink), textAlign = TextAlign.Center)
    }
}
