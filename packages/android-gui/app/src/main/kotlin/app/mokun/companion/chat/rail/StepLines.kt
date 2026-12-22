package app.mokun.companion.chat.rail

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
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.wire.PresentationPhase
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.companion.R
import app.mokun.companion.agents.AgentCup
import app.mokun.companion.chat.info.RunState
import app.mokun.companion.chat.info.SubAgentRun
import app.mokun.companion.chat.transcript.TranscriptGlyphs
import app.mokun.design.components.BreathingDot
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.rail.RailRowFacts
import app.mokun.kit.rail.TurnStepLogic

/** Width of the glyph column every sheet row shares; text starts at its end. */
internal val GlyphColumn = Space.s24

/** One call: its glyph, the runtime's title, one fact under it, and a page one tap away when it has a body. */
@Composable
internal fun StepLine(
    step: TurnStepSnapshot,
    modifier: Modifier = Modifier,
    mergedDetail: String? = null,
    retried: Int = 0,
    failure: String? = null,
    onOpen: (() -> Unit)? = null,
) {
    val colors = MokunTheme.colors
    val failed = step.phase == PresentationPhase.Failed
    val running = step.isInFlight
    val facts = remember(step, mergedDetail) {
        RailRowFacts.resolve(
            title = step.title,
            detail = mergedDetail ?: TurnStepLogic.finishedDetail(step.title, step.subtitle, step.summary),
            programs = listOfNotNull(step.program),
            outcome = step.outcome,
            running = running,
            failed = failed,
            merged = mergedDetail != null,
        )
    }
    val tap = if (onOpen != null) Modifier.clickable(onClick = onOpen).semantics { role = Role.Button } else Modifier
    val title = step.title.ifBlank { stringResource(R.string.tr_working) }
    val detail = facts.detail
    val mono = !failed && detail != null && (!step.targetPath.isNullOrEmpty() || looksLikeUrlOrHost(detail))
    val outcome = facts.outcome ?: facts.programs.joinToString(", ").ifEmpty { null }
    Row(
        modifier.fillMaxWidth().defaultMinSize(minHeight = TouchTarget).then(tap).padding(vertical = Space.s10),
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(GlyphColumn), contentAlignment = Alignment.Center) {
            MokunIcon(
                if (failed) AppGlyphs.Warning else TranscriptGlyphs.forStep(step.icon), null,
                size = IconSize.title, tint = if (failed) colors.danger else colors.inkMuted,
            )
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
                    Text(title, style = MokunText.chrome(TypeSize.label), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (detail != null) {
                        Text(
                            detail,
                            style = if (mono) MokunText.mono(TypeSize.caption, colors.inkSecondary) else MokunText.chrome(TypeSize.caption, color = colors.inkSecondary),
                            maxLines = 1,
                            overflow = if (mergedDetail == null) TextOverflow.MiddleEllipsis else TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                    }
                }
                Trailing(step, running, outcome, failed)
            }
            if (failed && failure != null && failure != detail) Muted(failure, maxLines = 2, color = colors.danger)
            if (retried > 0) Muted(stringResource(R.string.tr_retried), maxLines = 1)
        }
        if (onOpen != null) MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.caption, tint = colors.inkMuted)
    }
}

@Composable
private fun Trailing(step: TurnStepSnapshot, running: Boolean, outcome: String?, failed: Boolean) {
    val colors = MokunTheme.colors
    Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
        if (running) BreathingDot(colors.accent, IconSize.statusDot, stringResource(R.string.tr_running))
        if (outcome != null) Text(outcome, style = MokunText.chrome(TypeSize.caption, color = if (failed) colors.danger else colors.railInk), maxLines = 1)
        val add = step.additions ?: 0
        val del = step.deletions ?: 0
        if (!failed && step.countsInDiff == true && (add > 0 || del > 0)) DiffStat(add, del)
    }
}

private val hostPattern = Regex("^[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}(:\\d+)?(/\\S*)?$")

/** A URL or host reads in the monospace face, as the iPhone sets it. */
private fun looksLikeUrlOrHost(text: String): Boolean {
    val value = text.trim()
    if (value.isEmpty() || value.any { it.isWhitespace() }) return false
    return value.startsWith("http://") || value.startsWith("https://") || hostPattern.matches(value)
}

@Composable
internal fun DiffStat(additions: Int, deletions: Int, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(Space.s4)) {
        if (additions > 0) Text("+$additions", style = MokunText.chrome(TypeSize.label, color = colors.success.copy(alpha = 0.92f)).copy(fontFeatureSettings = "tnum"))
        if (deletions > 0) Text("−$deletions", style = MokunText.chrome(TypeSize.label, color = colors.danger).copy(fontFeatureSettings = "tnum"))
    }
}

@Composable
internal fun Muted(text: String, maxLines: Int = Int.MAX_VALUE, color: Color = MokunTheme.colors.inkSecondary, modifier: Modifier = Modifier) =
    Text(text, modifier, style = MokunText.chrome(TypeSize.caption, color = color), maxLines = maxLines, overflow = TextOverflow.Ellipsis)

/** The quiet line of reads and searches of one thought: "Explored", the targets it names, how many. */
@Composable
internal fun ExploreLine(chip: DisplayChip, onOpen: () -> Unit) {
    val colors = MokunTheme.colors
    val targets = chip.chip.targetsDetail { list, more -> stringResource(R.string.tr_targets_and_more, list, more) }
    Row(
        Modifier.fillMaxWidth().defaultMinSize(minHeight = TouchTarget).clickable(onClick = onOpen).semantics { role = Role.Button }.padding(vertical = Space.s10),
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MokunIcon(TranscriptGlyphs.stepIcons.getValue("read"), null, Modifier.width(GlyphColumn), size = IconSize.title, tint = colors.inkMuted)
        Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.tr_explored), style = MokunText.chrome(TypeSize.label), maxLines = 1)
            if (targets != null) Muted(targets, maxLines = 1)
        }
        Text("${chip.chip.count}", style = MokunText.chrome(TypeSize.caption, color = colors.railInk))
        MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.caption, tint = colors.inkMuted)
    }
}

/** A sub-agent's row: its cup, the agent's name as the runtime titled it, and whether it still runs. */
@Composable
internal fun AgentLine(chip: DisplayChip, run: SubAgentRun?, onOpen: (() -> Unit)?) {
    val colors = MokunTheme.colors
    val running = run?.isRunning ?: chip.latest.isInFlight
    val failed = (run?.state == RunState.Failed) || (run == null && chip.latest.phase == PresentationPhase.Failed)
    val tap = if (onOpen != null) Modifier.clickable(onClick = onOpen).semantics { role = Role.Button } else Modifier
    Row(
        Modifier.fillMaxWidth().defaultMinSize(minHeight = TouchTarget).then(tap).padding(vertical = Space.s10),
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AgentCup(run?.icon, side = GlyphColumn)
        Column(Modifier.weight(1f)) {
            Text(run?.name ?: chip.latest.title.ifBlank { stringResource(R.string.tr_sub_agent) }, style = MokunText.chrome(TypeSize.label, color = if (failed) colors.danger else colors.ink), maxLines = 2, overflow = TextOverflow.Ellipsis)
            (run?.title ?: chip.latest.subtitle)?.takeIf { it.isNotBlank() }?.let { Muted(it, maxLines = 2) }
        }
        if (running) BreathingDot(colors.accent, IconSize.statusDot, stringResource(R.string.tr_running))
        if (onOpen != null) MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.caption, tint = colors.inkMuted)
    }
}

/** An edit-check loop of one file: its title, what it did and whether it was checked. */
@Composable
internal fun RunLine(chip: DisplayChip, onOpen: () -> Unit) {
    val colors = MokunTheme.colors
    val run = chip.run
    val facts = run?.rounds.orEmpty().flatMap { RailRunLabelsFacts.of(it) }.groupBy { it.first }.map { (key, parts) -> key to parts.sumOf { it.second } }
    Row(
        Modifier.fillMaxWidth().defaultMinSize(minHeight = TouchTarget).clickable(onClick = onOpen).semantics { role = Role.Button }.padding(vertical = Space.s10),
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MokunIcon(TranscriptGlyphs.stepIcons.getValue("write"), null, Modifier.width(GlyphColumn), size = IconSize.title, tint = colors.inkMuted)
        Column(Modifier.weight(1f)) {
            Text(run?.run?.title?.ifBlank { null } ?: chip.latest.title, style = MokunText.chrome(TypeSize.label), maxLines = 2, overflow = TextOverflow.Ellipsis)
            val label = run?.run?.targetLabel?.ifBlank { null }
            val line = listOfNotNull(label) + facts.map { (key, n) -> RunFactText.of(key, n) }
            if (line.isNotEmpty()) Muted(line.joinToString(" · "), maxLines = 2)
        }
        if (chip.chip.isRunning) BreathingDot(colors.accent, IconSize.statusDot, stringResource(R.string.tr_running))
        MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.caption, tint = colors.inkMuted)
    }
}

