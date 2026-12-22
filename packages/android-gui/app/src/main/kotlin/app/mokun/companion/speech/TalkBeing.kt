package app.mokun.companion.speech

import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.center
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.mokun.design.motion.LocalReducedMotion
import app.mokun.kit.speech.TalkBeingDynamics
import app.mokun.kit.speech.TalkBeingPhase
import app.mokun.kit.speech.TalkBeingPose
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/**
 * The face of talk mode: an apricot orb with two eyes whose outline slowly morphs, drawn like
 * `TalkBeingDrawing.swift`. [level] is read when a frame is drawn, so a level that changes at audio rate never
 * recomposes the screen. With animations removed it holds one pose. The line under it names the phase, so the
 * being itself says nothing to a screen reader. [size] is the orb's diameter.
 */
@Composable
internal fun TalkBeing(phase: TalkBeingPhase, level: () -> Float?, size: Dp, modifier: Modifier = Modifier) {
    val reduced = LocalReducedMotion.current
    val dynamics = remember { TalkBeingDynamics() }
    val source by rememberUpdatedState(level)
    var now by remember { mutableLongStateOf(0L) }
    LaunchedEffect(reduced) { if (!reduced) while (true) withInfiniteAnimationFrameNanos { now = it } }
    Canvas(modifier.size(size * BEING_ROOM)) {
        val pose = dynamics.pose(phase, now / NANOS, source()?.toDouble(), reduced)
        val unit = size.toPx() / ORB_UNITS
        translate(this.size.center.x, this.size.center.y) {
            drawRings(pose, unit)
            drawBody(pose, unit)
            drawBubbles(pose, unit)
        }
    }
}

/** The being's own colors: art, not chrome, the same on a light and a dark ground. */
private object Ink {
    val highlight = Color(0xFFFFE1C2)
    val light = Color(0xFFFFB67F)
    val body = Color(0xFFF58A45)
    val deep = Color(0xFFE07434)
    val shade = Color(0xFFA1500E)
    val sheen = Color(0xFFFFF4E6)
    val eye = Color(0xFF3A1D08)
    val ring = Color(0xFFEBC593)
}

private fun DrawScope.drawRings(pose: TalkBeingPose, unit: Float) {
    for (ring in pose.rings) {
        if (ring.opacity <= INVISIBLE) continue
        drawCircle(Ink.ring.copy(alpha = ring.opacity.toFloat()), 110 * unit * ring.scale.toFloat(), Offset.Zero, style = Stroke(2.dp.toPx()))
    }
}

private fun DrawScope.drawBody(pose: TalkBeingPose, unit: Float) {
    val side = ORB_UNITS * unit
    val rect = Rect(Offset(-side / 2, -side / 2), Size(side, side))
    val shape = blob(rect, pose.radii)
    withTransform({
        rotate((pose.tilt * 180 / PI).toFloat(), Offset.Zero)
        scale((pose.bodyX * pose.held).toFloat(), (pose.bodyY * pose.held).toFloat(), Offset.Zero)
    }) {
        // Soft apricot glow below, as a radial falloff.
        val glow = Offset(0f, 30 * unit)
        val reach = 175 * unit
        drawCircle(
            Brush.radialGradient(0f to Ink.body.copy(alpha = 0.32f), 0.5f to Ink.body.copy(alpha = 0.2f), 1f to Ink.body.copy(alpha = 0f), center = glow, radius = reach),
            reach, glow,
        )
        drawPath(
            shape,
            Brush.radialGradient(
                0f to Ink.highlight, 0.3f to Ink.light, 0.72f to Ink.body, 1f to Ink.deep,
                center = Offset(rect.left + side * 0.34f, rect.top + side * 0.28f), radius = side * 0.977f,
            ),
        )
        clipPath(shape) {
            // Inner shade toward the bottom right.
            drawRect(
                Brush.radialGradient(
                    0.55f to Ink.shade.copy(alpha = 0f), 1f to Ink.shade.copy(alpha = 0.25f),
                    center = Offset(-14 * unit, -20 * unit), radius = 135 * unit,
                ),
                Offset(-side, -side), Size(side * 2, side * 2),
            )
            if (pose.sheen > INVISIBLE) drawSheen(pose, rect)
        }
        drawEyes(pose, unit)
    }
}

/** A light band, 2.5 orbs wide, that slides left to right across the surface. */
private fun DrawScope.drawSheen(pose: TalkBeingPose, rect: Rect) {
    val width = rect.width * 2.5f
    val left = rect.left - 1.5f * rect.width * (1.6 - 2.2 * pose.sheenProgress).toFloat()
    val center = Offset(left + width / 2, rect.center.y)
    val angle = 115 * PI / 180
    val length = abs(width * sin(angle)) + abs(rect.height * cos(angle))
    val half = Offset((sin(angle) * length / 2).toFloat(), (-cos(angle) * length / 2).toFloat())
    val clear = Ink.sheen.copy(alpha = 0f)
    drawRect(
        Brush.linearGradient(0.35f to clear, 0.5f to Ink.sheen.copy(alpha = (0.55 * pose.sheen).toFloat()), 0.65f to clear, start = center - half, end = center + half),
        Offset(left, rect.top), Size(width, rect.height),
    )
}

private fun DrawScope.drawEyes(pose: TalkBeingPose, unit: Float) {
    val width = 14 * unit
    val height = maxOf(1.0, pose.eyeHeight * pose.blink).toFloat() * unit
    for (side in listOf(-1, 1)) {
        val center = Offset((side * 22 + pose.lookX).toFloat() * unit, (-pose.eyeLift + pose.lookY).toFloat() * unit)
        drawRoundRect(Ink.eye, Offset(center.x - width / 2, center.y - height / 2), Size(width, height), CornerRadius(minOf(width, height) / 2))
    }
}

/** Three dots growing toward the top right, one after another. */
private fun DrawScope.drawBubbles(pose: TalkBeingPose, unit: Float) {
    THOUGHT_SPOTS.zip(pose.bubbles) { (at, diameter), bubble ->
        if (bubble.opacity > INVISIBLE) {
            drawCircle(
                Ink.light.copy(alpha = bubble.opacity.toFloat()), diameter / 2 * bubble.scale.toFloat() * unit,
                Offset(at.x * unit, (at.y + bubble.rise.toFloat()) * unit),
            )
        }
    }
}

/** A rounded rectangle with a different elliptical radius per corner, as CSS `border-radius` draws it. */
private fun blob(rect: Rect, radii: List<Double>): Path {
    val (tlx, trx, brx, blx) = radii.take(4).map { (rect.width * it / 100).toFloat() }
    val (tly, topRight, bry, bly) = radii.drop(4).map { (rect.height * it / 100).toFloat() }
    val open = 1 - KAPPA
    return Path().apply {
        moveTo(rect.left + tlx, rect.top)
        lineTo(rect.right - trx, rect.top)
        cubicTo(rect.right - trx * open, rect.top, rect.right, rect.top + topRight * open, rect.right, rect.top + topRight)
        lineTo(rect.right, rect.bottom - bry)
        cubicTo(rect.right, rect.bottom - bry * open, rect.right - brx * open, rect.bottom, rect.right - brx, rect.bottom)
        lineTo(rect.left + blx, rect.bottom)
        cubicTo(rect.left + blx * open, rect.bottom, rect.left, rect.bottom - bly * open, rect.left, rect.bottom - bly)
        lineTo(rect.left, rect.top + tly)
        cubicTo(rect.left, rect.top + tly * open, rect.left + tlx * open, rect.top, rect.left + tlx, rect.top)
        close()
    }
}

/** The square kept for the being around its orb, as a multiple of the orb's diameter. @provenance design */
private const val BEING_ROOM = 1.5f

/** The orb's diameter in the units the being is designed in. @provenance design */
private const val ORB_UNITS = 210f

/** A cubic curve's handle length for a quarter circle. @provenance derived */
private const val KAPPA = 0.5522848f
private const val INVISIBLE = 0.001
private const val NANOS = 1e9
private val THOUGHT_SPOTS = listOf(Offset(79f, -67f) to 10f, Offset(99.5f, -92.5f) to 15f, Offset(117f, -125f) to 22f)
