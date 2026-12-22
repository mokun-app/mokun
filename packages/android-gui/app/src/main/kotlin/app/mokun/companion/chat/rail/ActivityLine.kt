package app.mokun.companion.chat.rail

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.companion.chat.transcript.LiveUi
import app.mokun.companion.chat.transcript.ToolIndex
import app.mokun.companion.chat.transcript.TurnUi
import app.mokun.design.components.BreathingDot
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.motion.LocalReducedMotion
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.MotionTokens
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.rail.ThinkingDuration
import kotlinx.coroutines.delay

/** The clock of a live line: the wall time, ticking once a second while a turn runs. */
@Composable
internal fun rememberNow(running: Boolean): State<Long> = produceState(System.currentTimeMillis(), running) {
    while (running) {
        value = System.currentTimeMillis()
        delay(TICK_MS)
    }
}

/** A finished turn's work in one quiet line; a tap opens the steps. Null turn or nothing to open draws nothing. */
@Composable
internal fun FinishedActivityLine(turn: TurnUi, summary: TurnActivitySummary, tools: ToolIndex, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    val base = RailText.headline(summary.headline, 0)
    val failed = if (summary.failedRows > 0) RailText.failed(summary.failedRows) else null
    val text = buildAnnotatedString {
        append(base)
        if (failed != null) {
            append(" · ")
            withStyle(SpanStyle(color = colors.danger)) { append(failed) }
        }
    }
    val leading = when {
        summary.failedRows > 0 -> AppGlyphs.Alert to colors.danger
        summary.toolRows > 0 -> AppGlyphs.DoneCircle to colors.inkMuted
        else -> BRAIN to colors.inkMuted
    }
    val reason = summary.lastFailure?.let { step ->
        failureWithTarget(step, remember(step, tools) { failureReason(step, tools[step]) } ?: stringResource(R.string.tr_step_failed_plain))
    }
    LineRow(text, onOpen, modifier, leading = leading, reason = reason)
}

/** The running turn's line: what it waits for or does now, with the clock; the words slide as they change. */
@Composable
internal fun LiveActivityLine(live: LiveUi, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    val steps = live.turn?.steps.orEmpty()
    val words = remember(steps, live.status, live.plan) { LiveWords.of(steps, live.status, live.plan) }
    val now by rememberNow(true)
    val text = liveText(words, steps, now)
    val reduced = LocalReducedMotion.current
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        BreathingDot(MokunTheme.colors.accent, IconSize.statusDot, null, Modifier.padding(end = Space.s8))
        AnimatedContent(
            targetState = text,
            transitionSpec = { slide(reduced) },
            modifier = Modifier.weight(1f),
            label = "live words",
        ) { shown -> LineRow(AnnotatedString(shown), onOpen, Modifier, leading = null) }
    }
}

@Composable
private fun liveText(words: LiveWords, steps: List<app.mokun.client.wire.TurnStepSnapshot>, now: Long): String {
    val clock = ThinkingDuration.turnElapsedMs(steps.toRailSteps(), now)?.takeIf { it >= TurnActivitySummary.MIN_ELAPSED_MS }
    val base = when (words.kind) {
        LiveWords.Kind.Wait -> stringResource(if (words.waitStatus == LiveStatus.AwaitingPermission) R.string.tr_waiting_permission else R.string.tr_waiting_input)
        LiveWords.Kind.Plan -> words.plan!!.let { stringResource(R.string.tr_plan_item, it.position, it.total, it.content) }
        LiveWords.Kind.Tool -> words.runningTool!!.title.ifBlank { stringResource(R.string.tr_working) }
        LiveWords.Kind.Thought -> stringResource(R.string.tr_thinking)
        LiveWords.Kind.Status -> stringResource(if (words.status == LiveStatus.Compacting) R.string.tr_compacting else R.string.tr_waiting_provider)
        LiveWords.Kind.Working -> stringResource(R.string.tr_working)
    }
    val showsClock = clock != null && words.kind != LiveWords.Kind.Wait && words.kind != LiveWords.Kind.Plan
    return if (showsClock) "$base · ${RailText.duration(clock!!)}" else base
}

/** Slide morph of changing words: the old ones leave up, the new ones rise in; none of it with reduced motion. */
private fun slide(reduced: Boolean): ContentTransform {
    if (reduced) return EnterTransition.None togetherWith ExitTransition.None
    val out = MotionTokens.SlideOut
    val inn = MotionTokens.SlideIn
    val rise = (inn.offset).toInt()
    return (
        slideInVertically(tween(inn.durationMs, inn.delayMs, CubicBezierEasing(inn.x1, inn.y1, inn.x2, inn.y2))) { rise } +
            fadeIn(tween(inn.durationMs, inn.delayMs))
        ) togetherWith (
        slideOutVertically(tween(out.durationMs, out.delayMs, CubicBezierEasing(out.x1, out.y1, out.x2, out.y2))) { -out.offset.toInt() } +
            fadeOut(tween(out.durationMs))
        )
}

@Composable
private fun LineRow(text: AnnotatedString, onOpen: () -> Unit, modifier: Modifier, leading: Pair<Int, Color>?, reason: String? = null) {
    val description = stringResource(R.string.tr_shows_steps)
    val spoken = listOfNotNull(text, reason, description).joinToString(". ")
    Column(
        modifier.fillMaxWidth().clickable(onClick = onOpen)
            .semantics(mergeDescendants = true) { role = Role.Button; contentDescription = spoken },
    ) {
        Row(
            Modifier.defaultMinSize(minHeight = TouchTarget),
            horizontalArrangement = Arrangement.spacedBy(Space.s8),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (leading != null) {
                Box(Modifier.width(GLYPH_COLUMN), contentAlignment = Alignment.Center) { MokunIcon(leading.first, null, size = IconSize.large, tint = leading.second) }
            }
            Text(text, style = MokunText.chrome(TypeSize.label, color = MokunTheme.colors.inkSecondary), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.toolbar, tint = MokunTheme.colors.inkMuted)
        }
        if (reason != null) Muted(reason, maxLines = 2, color = MokunTheme.colors.danger, modifier = Modifier.padding(start = GLYPH_COLUMN + Space.s8, bottom = Space.s6))
    }
}

/** The glyph column both activity lines share. @provenance design */
private val GLYPH_COLUMN = 24.dp

/** Phosphor `brain`, the glyph of a turn that only thought. */
private const val BRAIN = 0xE74E

/** One tick of the live clock. @provenance design */
private const val TICK_MS = 1000L
