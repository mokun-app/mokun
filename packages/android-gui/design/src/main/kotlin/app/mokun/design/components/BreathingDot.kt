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
    val reduced = LocalReducedMotion.current
    val alpha = if (reduced) {
        1f
    } else {
        rememberInfiniteTransition(label = "breath").animateFloat(
            initialValue = MotionTokens.AliveMinOpacity,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween((MotionTokens.AliveBreathPeriodS * MILLIS / 2).toInt()), RepeatMode.Reverse),
            label = "breath",
        ).value
    }
    val semantic = if (description == null) modifier else modifier.semantics { contentDescription = description }
    Box(semantic.size(diameter).alpha(alpha).background(color, CircleShape))
}

private const val MILLIS = 1000f
