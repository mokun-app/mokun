package app.mokun.design.components

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import app.mokun.design.motion.LocalReducedMotion
import app.mokun.design.tokens.MotionTokens

/** The dot of a running thing: it breathes with the shared period, and holds still when animations are removed. */
@Composable
fun BreathingDot(color: Color, diameter: Dp, description: String?, modifier: Modifier = Modifier) {
    val semantic = if (description == null) modifier else modifier.semantics { contentDescription = description }
    Box(semantic.size(diameter).alpha(breathAlpha()).background(color, CircleShape))
}

/**
 * The opacity of something alive right now: one shared breath down to [softest], and full when animations
 * are removed. A control that must stay readable passes a higher [softest] than a dot.
 */
@Composable
fun breathAlpha(softest: Float = MotionTokens.AliveMinOpacity): Float {
    if (LocalReducedMotion.current) return 1f
    return rememberInfiniteTransition(label = "breath").animateFloat(
        initialValue = softest,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween((MotionTokens.AliveBreathPeriodS * MILLIS / 2).toInt()), RepeatMode.Reverse),
        label = "breath",
    ).value
}

private const val MILLIS = 1000f
