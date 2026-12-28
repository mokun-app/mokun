package app.mokun.companion.chat.rail

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.companion.R
import app.mokun.companion.chat.markdown.CodeBlock
import app.mokun.companion.chat.transcript.ToolIndex
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.rail.StepDetail
import app.mokun.kit.rail.StepDetailOutput

/** One call opened: what the runtime read out of its result, then the verbatim parts behind controls. */
@Composable
internal fun StepPage(step: TurnStepSnapshot, tool: ChatMessage?, actions: RailActions) {
    val body = remember(step, tool) { StepBody.of(step, tool) }
    Column(
        Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Space.s16, vertical = Space.s8),
        verticalArrangement = Arrangement.spacedBy(Space.s12),
    ) {
        if (body == null) return@Column
        val detail = body.detail
        detail?.blocks?.forEach { block -> DetailBlock(block, detail, body, actions) }
        body.diff?.let { DiffView(it) }
    }
}

@Composable
private fun DetailBlock(block: StepDetail.Block, detail: StepDetail, body: StepBody, actions: RailActions) {
    val colors = MokunTheme.colors
    when (block) {
        StepDetail.Block.FAILURE -> Text(detail.failure.orEmpty(), style = MokunText.chrome(TypeSize.label, color = colors.danger))
        StepDetail.Block.FACTS -> Column(verticalArrangement = Arrangement.spacedBy(Space.s6)) {
            detail.facts.orEmpty().forEach { fact ->
                Row(horizontalArrangement = Arrangement.spacedBy(Space.s12)) {
                    Text(fact.label, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), modifier = Modifier.weight(0.4f))
                    Text(fact.value, style = MokunText.chrome(TypeSize.label), modifier = Modifier.weight(0.6f))
                }
            }
        }
        StepDetail.Block.CHECKS -> Column(verticalArrangement = Arrangement.spacedBy(Space.s6)) {
            detail.checks.orEmpty().sortedBy { it.passed }.forEach { check ->
                Row(horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
                    MokunIcon(if (check.passed) AppGlyphs.Check else AppGlyphs.Warning, null, size = IconSize.control, tint = if (check.passed) colors.success else colors.danger)
                    Column {
                        Text(check.label, style = if (check.code == true) MokunText.mono(TypeSize.caption, colors.ink) else MokunText.chrome(TypeSize.label))
                        check.note?.let { Muted(it) }
                    }
                }
            }
        }
        StepDetail.Block.LIST -> detail.list?.let { list ->
            Column(verticalArrangement = Arrangement.spacedBy(Space.s8)) {
                list.records.forEach { record ->
                    Column {
                        val open = record.url?.let { url -> Modifier.clickable(role = Role.Button) { actions.env.onLink(url) } } ?: Modifier
                        Text(record.title, style = MokunText.chrome(TypeSize.label, FontWeight.Medium, if (record.url != null) colors.accent else colors.ink), modifier = open.heightIn(min = if (record.url != null) TouchTarget else 0.dp))
                        record.site?.let { Muted(it) }
                        record.snippet?.let { Muted(it, maxLines = 3, color = colors.inkMuted) }
                        record.fields.orEmpty().forEach { Muted("${it.label}: ${it.value}") }
                    }
                }
                list.moreLabel?.let { Muted(it) }
            }
        }
        StepDetail.Block.OUTPUT -> detail.output?.let { RawOutput(it, detail, body, actions) }
        StepDetail.Block.IMAGES -> Column(verticalArrangement = Arrangement.spacedBy(Space.s8)) {
            detail.images.orEmpty().forEach { ref -> app.mokun.companion.chat.markdown.ImageBlock("", ref, actions.env) }
        }
    }
}

/** Verbatim output: its preview, or behind a control of its own when the detail says so; whole text on request. */
@Composable
private fun RawOutput(output: StepDetailOutput, detail: StepDetail, body: StepBody, actions: RailActions) {
    val label = detail.rawControlLabel
    var shown by remember { mutableStateOf(label == null) }
    var whole by remember { mutableStateOf<String?>(null) }
    var wanted by remember { mutableStateOf(false) }
    LaunchedEffect(wanted) {
        if (wanted) whole = body.messageId?.let { actions.loadBodies(it) }?.output
    }
    Column(verticalArrangement = Arrangement.spacedBy(Space.s6)) {
        if (!shown && label != null) {
            Text(label, style = MokunText.chrome(TypeSize.label, FontWeight.Medium, MokunTheme.colors.accent), modifier = Modifier.heightIn(min = TouchTarget).clickable(role = Role.Button) { shown = true }.padding(vertical = Space.s12))
        } else {
            output.command?.let { Text(it, style = MokunText.mono(TypeSize.caption, MokunTheme.colors.inkSecondary)) }
            Column(Modifier.heightIn(max = OUTPUT_HEIGHT).verticalScroll(rememberScrollState())) {
                CodeBlock("", whole ?: output.preview, embedded = true)
            }
            output.exitCode?.let { Muted(stringResource(R.string.tr_exit_code, it)) }
            if (output.truncated && whole == null && body.messageId != null) {
                Text(stringResource(R.string.tr_show_full_output), style = MokunText.chrome(TypeSize.label, FontWeight.Medium, MokunTheme.colors.accent), modifier = Modifier.heightIn(min = TouchTarget).clickable(role = Role.Button) { wanted = true }.padding(vertical = Space.s12))
            }
        }
    }
}

/** A unified diff: each changed line on a tinted band across the block, never wrapped into a pill. */
@Composable
internal fun DiffView(diff: String) {
    val colors = MokunTheme.colors
    val lines = remember(diff) { DiffLines.of(diff) }
    // As wide as the longest line and never narrower than the block, so every band reaches across it.
    Column(Modifier.fillMaxWidth().background(colors.panelMuted).horizontalScroll(rememberScrollState()).width(IntrinsicSize.Max)) {
        lines.forEach { line ->
            val (fill, ink) = when (line.kind) {
                DiffKind.Added -> colors.success.copy(alpha = TINT) to colors.success
                DiffKind.Removed -> colors.danger.copy(alpha = TINT) to colors.danger
                DiffKind.Hunk -> androidx.compose.ui.graphics.Color.Transparent to colors.inkMuted
                DiffKind.Context -> androidx.compose.ui.graphics.Color.Transparent to colors.inkSecondary
            }
            Text(line.text.ifEmpty { " " }, style = MokunText.mono(TypeSize.caption, ink), softWrap = false, modifier = Modifier.fillMaxWidth().background(fill).padding(horizontal = Space.s10, vertical = Space.s2))
        }
    }
}

/** A run's rounds, each with its counted facts and the steps it holds. */
@Composable
internal fun RunPage(chip: DisplayChip, tools: ToolIndex, onStep: (String) -> Unit) {
    val run = chip.run ?: return
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Space.s16, vertical = Space.s8)) {
        run.rounds.forEach { round ->
            val facts = RailRunLabelsFacts.of(round).map { (key, n) -> RunFactText.of(key, n) }.joinToString(" · ")
            Text(stringResource(R.string.tr_round, round.number) + if (facts.isNotEmpty()) " · $facts" else "", style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, MokunTheme.colors.inkSecondary), modifier = Modifier.padding(top = Space.s12))
            round.steps.forEach { step -> StepLine(step, failure = failureReason(step, tools[step]), onOpen = if (!step.isInFlight && StepBody.of(step, tools[step]) != null) ({ onStep(step.id) }) else null) }
        }
    }
}

/** Opacity of a changed line's band. @provenance design */
private const val TINT = 0.12f

/** Output taller than this scrolls inside the page. @provenance design */
private val OUTPUT_HEIGHT = 240.dp
