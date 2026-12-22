package app.mokun.companion.browser

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.animateOffsetAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.design.motion.LocalReducedMotion
import app.mokun.design.theme.MokunColors
import app.mokun.design.theme.MokunText
import app.mokun.design.tokens.Opacity
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.browser.AgentGeometry
import app.mokun.kit.browser.Rc
import app.mokun.kit.browser.Sz
import kotlinx.coroutines.delay
import kotlin.math.hypot

/** The page keeps its own colours, so what is drawn over it is the light palette whatever the app's theme. */
private val OnPage = MokunColors.of(darkTheme = false, increasedContrast = false)

/**
 * The agent's pointer and target frame over the streamed page. Decorative: the dock announces what the agent does.
 * [imageRect] is the drawn page in this surface's pixels, [viewport] the page's own CSS size.
 */
@Composable
internal fun BrowserAgentOverlay(intent: AgentIntent?, driving: Boolean, imageRect: Rc, viewport: Sz, modifier: Modifier = Modifier) {
    val reduced = LocalReducedMotion.current
    var shown by remember { mutableStateOf<AgentIntent?>(null) }
    var idle by remember { mutableStateOf(false) }
    var ring by remember { mutableIntStateOf(0) }
    LaunchedEffect(intent?.seq) {
        if (intent != null && intent.seq != shown?.seq) { shown = intent; idle = false; ring++ }
    }
    LaunchedEffect(shown?.seq) {
        if (shown != null) { delay(AgentGeometry.IDLE_FADE_MS); idle = true }
    }
    val current = shown
    val target = current?.let { AgentGeometry.surfaceRect(it.rect, imageRect, viewport) }
    val tip = current?.let { AgentGeometry.tip(if (it.verb == AgentIntent.Verb.Drag) it.to ?: it.rect else it.rect, imageRect, viewport) }
    val visible = current != null && target != null && tip != null && (!idle || driving)
    val fade = animateFloatAsState(if (visible) 1f else 0f, if (reduced) snap() else tween(FADE_MS), label = "agent-fade").value
    if (current == null || target == null || tip == null || fade == 0f) return
    val glide = AgentGeometry.glideSeconds(hypot(tip.x - imageRect.midX, tip.y - imageRect.midY))
    val at = animateOffsetAsState(
        Offset(tip.x.toFloat(), tip.y.toFloat()),
        if (reduced) snap() else tween((glide * 1000).toInt(), easing = GLIDE_EASING), label = "agent-pointer",
    ).value
    Box(modifier.fillMaxSize().alpha(fade).clearAndSetSemantics {}) {
        val accent = if (driving) OnPage.inkMuted else OnPage.accent
        Canvas(Modifier.fillMaxSize()) {
            if (target.width > 0 || target.height > 0) drawTargetFrame(target, accent)
            val end = current.to?.takeIf { current.verb == AgentIntent.Verb.Drag }?.let { AgentGeometry.surfaceRect(it, imageRect, viewport) }
            if (end != null) drawTrail(Offset(target.midX.toFloat(), target.midY.toFloat()), Offset(end.midX.toFloat(), end.midY.toFloat()))
        }
        val clicked = current.verb == AgentIntent.Verb.Click
        if (ring > 0 && !driving && clicked && !reduced) ClickRing(ring, at)
        AgentPointer(driving, pressed = clicked && ring > 0, at)
    }
}

private val GLIDE_EASING = CubicBezierEasing(0.2f, 0.8f, 0.2f, 1f)

/** @provenance design: the cursor's fade in and out. */
private const val FADE_MS = 200

private fun DrawScope.drawTargetFrame(target: Rc, color: Color) {
    val w = maxOf(target.width.toFloat(), 8.dp.toPx())
    val h = maxOf(target.height.toFloat(), 8.dp.toPx())
    val topLeft = Offset(target.midX.toFloat() - w / 2, target.midY.toFloat() - h / 2)
    val corner = CornerRadius(Radius.badge.toPx())
    drawRoundRect(color.copy(alpha = Opacity.tint), topLeft, Size(w, h), corner)
    drawRoundRect(color, topLeft, Size(w, h), corner, style = Stroke(2.dp.toPx()))
}

private fun DrawScope.drawTrail(from: Offset, to: Offset) {
    drawLine(
        OnPage.accent, from, to, strokeWidth = 2.dp.toPx(), cap = StrokeCap.Round,
        pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx())),
    )
}

/** One pulse where the pointer lands. */
@Composable
private fun ClickRing(key: Int, at: Offset) {
    val grown = remember(key) { Animatable(0f) }
    LaunchedEffect(key) { grown.animateTo(1f, tween(RING_MS)) }
    val diameter = RING_SIDE
    Canvas(Modifier.fillMaxSize()) {
        val scale = 0.4f + 1.1f * grown.value
        drawCircle(OnPage.accent.copy(alpha = 1f - grown.value), radius = diameter.toPx() / 2 * scale, center = at, style = Stroke(2.dp.toPx()))
    }
}

private val RING_SIDE = 28.dp

/** @provenance design: the click ring's pulse. */
private const val RING_MS = 280

private val ARROW_SIDE = 20.dp
private val HOTSPOT = Offset(2.8f, 1.6f)
private val LABEL_OFFSET_X = 14.dp
private val LABEL_OFFSET_Y = 16.dp
private const val ARROW_GRID = 24f
private const val PRESSED_SCALE = 0.92f

/** The arrow (24 grid, an ink contour under the apricot body) with its `>_ Mokun` label; its tip lands on [at]. */
@Composable
private fun AgentPointer(driving: Boolean, pressed: Boolean, at: Offset) {
    val density = LocalDensity.current.density
    val fill = if (driving) OnPage.inkMuted else OnPage.accentFill
    val ink = OnPage.onAccent
    val toTip = ARROW_SIDE.value / ARROW_GRID * density
    val origin = IntOffset((at.x - HOTSPOT.x * toTip).toInt(), (at.y - HOTSPOT.y * toTip).toInt())
    Box(Modifier.offset { origin }) {
        Canvas(Modifier.size(ARROW_SIDE)) {
            val unit = size.width / ARROW_GRID * (if (pressed) PRESSED_SCALE else 1f)
            val path = Path().apply {
                moveTo(5 * unit, 4 * unit)
                lineTo(19 * unit, 10.8f * unit)
                quadraticTo(13.2f * unit, 12.4f * unit, 11 * unit, 19 * unit)
                close()
            }
            drawPath(path, ink, style = Stroke(6.6f * unit, join = StrokeJoin.Round))
            drawPath(path, fill)
            drawPath(path, fill, style = Stroke(3f * unit, join = StrokeJoin.Round))
        }
        Box(
            Modifier.offset(LABEL_OFFSET_X, LABEL_OFFSET_Y).height(Space.s20).background(ink, CircleShape)
                .border(1.dp, OnPage.panelBackground, CircleShape).padding(horizontal = Space.s6),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                ">_ " + if (driving) stringResource(R.string.browser_pointer_paused) else "Mokun",
                style = MokunText.mono(TypeSize.micro, OnPage.panelBackground).copy(fontWeight = FontWeight.SemiBold),
                maxLines = 1, softWrap = false,
            )
        }
    }
}
