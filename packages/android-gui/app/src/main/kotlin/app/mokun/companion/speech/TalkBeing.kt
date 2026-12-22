package app.mokun.companion.speech

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.unit.Dp
import app.mokun.design.motion.LocalReducedMotion
import app.mokun.design.theme.MokunTheme
import app.mokun.kit.speech.TalkPhase

/**
 * The orb that shows the phase: it follows the microphone's [level] while the person speaks, breathes while the
 * answer is thought or said, and holds still when paused, failed, or when animations are removed.
 */
@Composable
internal fun TalkOrb(phase: TalkPhase, level: Float, size: Dp, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    val reduced = LocalReducedMotion.current
    val breath = if (reduced) 0f else rememberInfiniteTransition(label = "orb").animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(BREATH_MS, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "breath",
    ).value
    val scale = when (phase) {
        TalkPhase.Listening -> 1f + LEVEL_GAIN * level
        TalkPhase.Thinking -> 1f + THINK_GAIN * breath
        TalkPhase.Speaking -> 1f + SPEAK_GAIN * breath
        else -> 1f
    }
    val alive = phase == TalkPhase.Listening || phase == TalkPhase.Thinking || phase == TalkPhase.Speaking
    val glow = if (alive) colors.accent else colors.inkMuted
    Box(modifier.size(size)) {
        Canvas(Modifier.size(size)) {
            val center = Offset(this.size.width / 2, this.size.height / 2)
            val radius = this.size.minDimension / 2 / MAX_SCALE
            drawCircle(
                Brush.radialGradient(listOf(glow.copy(alpha = HALO_ALPHA), glow.copy(alpha = 0f)), center, radius * MAX_SCALE),
                radius * MAX_SCALE, center,
            )
            drawCircle(
                Brush.verticalGradient(listOf(colors.accentFill, glow.copy(alpha = if (alive) 1f else BODY_DIM)), center.y - radius, center.y + radius),
                radius * scale, center,
            )
        }
    }
}

private const val BREATH_MS = 1_400
private const val LEVEL_GAIN = 0.28f
private const val THINK_GAIN = 0.06f
private const val SPEAK_GAIN = 0.16f
private const val MAX_SCALE = 1.5f
private const val HALO_ALPHA = 0.35f
private const val BODY_DIM = 0.5f
