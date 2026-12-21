package app.mokun.companion.chat.rail

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.companion.R
import app.mokun.companion.chat.markdown.MarkdownEnv
import app.mokun.companion.chat.markdown.MarkdownView
import app.mokun.companion.chat.markdown.MarkdownVoice
import app.mokun.companion.chat.transcript.StepBodies
import app.mokun.companion.chat.transcript.ToolIndex
import app.mokun.companion.chat.transcript.TurnUi
import app.mokun.design.components.MokunSheet
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** What the sheet may ask of its surroundings. */
@Immutable
internal class RailActions(
    val env: MarkdownEnv,
    val onOpenSubAgent: ((String) -> Unit)?,
    val loadBodies: suspend (messageId: String) -> StepBodies?,
)

private sealed interface SheetPage {
    data object Overview : SheetPage

    data class Explore(val chipId: String) : SheetPage

    data class Step(val stepId: String) : SheetPage

    data class Run(val chipId: String) : SheetPage
}

/** The steps of a turn: beats of thoughts and calls, each call a line that may open its own page. */
@Composable
internal fun ActivitySheet(turn: TurnUi, live: Boolean, tools: ToolIndex, actions: RailActions, onDismiss: () -> Unit) {
    val sections = remember(turn, live) { RailDisplay.sections(turn.steps, turn.groups, live) }
    val stack = remember { mutableStateListOf<SheetPage>(SheetPage.Overview) }
    val page = stack.last()
    val chips = remember(sections) { sections.flatMap { s -> s.beats.flatMap { it.chips } }.associateBy { it.chip.id } }
    val steps = remember(turn) { turn.steps.associateBy { it.id } }
    val up = { stack.removeAt(stack.lastIndex); Unit }
    MokunSheet(onDismiss, onBack = up.takeIf { stack.size > 1 }) {
        SheetHeader(page, onBack = up, titleFor = { titleOf(it, steps) })
        when (page) {
            SheetPage.Overview -> Overview(sections, live, tools, actions) { stack.add(it) }
            is SheetPage.Explore -> chips[page.chipId]?.let { chip ->
                LazyColumn(Modifier.padding(horizontal = Space.s16)) {
                    items(chip.members, key = { it.id }) { step -> StepLine(step, onOpen = openerFor(step, tools) { stack.add(SheetPage.Step(step.id)) }) }
                }
            }
            is SheetPage.Step -> steps[page.stepId]?.let { StepPage(it, tools[it], actions) }
            is SheetPage.Run -> chips[page.chipId]?.let { RunPage(it, tools) { stack.add(SheetPage.Step(it)) } }
        }
    }
}

@Composable
private fun titleOf(page: SheetPage, steps: Map<String, TurnStepSnapshot>): String = when (page) {
    SheetPage.Overview -> stringResource(R.string.tr_steps_title)
    is SheetPage.Explore -> stringResource(R.string.tr_explored)
    is SheetPage.Step -> steps[page.stepId]?.title.orEmpty().ifBlank { stringResource(R.string.tr_steps_title) }
    is SheetPage.Run -> stringResource(R.string.tr_steps_title)
}

private fun openerFor(step: TurnStepSnapshot, tools: ToolIndex, open: () -> Unit): (() -> Unit)? =
    if (!step.isInFlight && StepBody.of(step, tools[step]) != null) open else null

@Composable
private fun SheetHeader(page: SheetPage, onBack: () -> Unit, titleFor: @Composable (SheetPage) -> String) {
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s8), verticalAlignment = Alignment.CenterVertically) {
        if (page != SheetPage.Overview) {
            Box(Modifier.width(TouchTarget).height(TouchTarget).clickable(onClick = onBack).semantics { role = Role.Button }, contentAlignment = Alignment.Center) {
                MokunIcon(AppGlyphs.CaretLeft, stringResource(R.string.tr_back), size = IconSize.toolbar)
            }
        } else {
            Box(Modifier.width(Space.s16))
        }
        Text(titleFor(page), style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Overview(sections: List<DisplaySection>, live: Boolean, tools: ToolIndex, actions: RailActions, push: (SheetPage) -> Unit) {
    LazyColumn(Modifier.fillMaxWidth().heightIn(max = SHEET_MAX_HEIGHT), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = Space.s16, vertical = Space.s8)) {
        sections.forEach { section ->
            item(key = "s:${section.id}") { SectionView(section, live, tools, actions, push) }
        }
    }
}

@Composable
private fun SectionView(section: DisplaySection, live: Boolean, tools: ToolIndex, actions: RailActions, push: (SheetPage) -> Unit) {
    var revealed by remember(section.id) { mutableStateOf(false) }
    val hidden = RailDisplay.hiddenBeatCount(section, revealed)
    Column(Modifier.fillMaxWidth()) {
        section.group?.headlineText?.takeIf { it.isNotBlank() }?.let { head ->
            Text(head, style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold), modifier = Modifier.padding(vertical = Space.s8))
        }
        if (hidden > 0) {
            Text(
                pluralStringResource(R.plurals.tr_earlier_steps, section.foldedSteps, section.foldedSteps),
                style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkSecondary),
                modifier = Modifier.heightIn(min = TouchTarget).clickable { revealed = true }.semantics { role = Role.Button }.padding(vertical = Space.s12),
            )
        }
        section.beats.drop(hidden).forEach { beat ->
            BeatView(beat, openWindow = live && beat.id == section.newestThoughtBeatId, tools, actions, section, push)
        }
    }
}

@Composable
private fun BeatView(beat: DisplayBeat, openWindow: Boolean, tools: ToolIndex, actions: RailActions, section: DisplaySection, push: (SheetPage) -> Unit) {
    var whole by remember(beat.id) { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth()) {
        if (beat.thought.isNotEmpty()) {
            val limit = if (whole) Int.MAX_VALUE else if (openWindow) LIVE_THOUGHT_LINES else THOUGHT_LINES
            Box(Modifier.padding(start = GlyphColumn + Space.s12, top = Space.s8, bottom = Space.s4).clickable { whole = !whole }.semantics { role = Role.Button }) {
                ClippedThought(beat.thought, limit, actions.env)
            }
        }
        beat.chips.forEach { chip -> ChipView(chip, tools, actions, push) }
    }
}

@Composable
private fun ChipView(chip: DisplayChip, tools: ToolIndex, actions: RailActions, push: (SheetPage) -> Unit) {
    when (chip.chip.kind) {
        app.mokun.kit.rail.RailChip.Kind.EXPLORE -> ExploreLine(chip) { push(SheetPage.Explore(chip.chip.id)) }
        app.mokun.kit.rail.RailChip.Kind.AGENT -> AgentLine(chip, actions.onOpenSubAgent)
        app.mokun.kit.rail.RailChip.Kind.RUN -> RunLine(chip) { push(SheetPage.Run(chip.chip.id)) }
        app.mokun.kit.rail.RailChip.Kind.TOOL -> {
            val merged = if (chip.chip.count > 1) chip.chip.targetsDetail { list, more -> stringResource(R.string.tr_targets_and_more, list, more) } else null
            val last = chip.latest
            StepLine(last, mergedDetail = merged, retried = chip.retried.size, onOpen = openerFor(last, tools) { push(SheetPage.Step(last.id)) })
        }
    }
}

/** A thought as quiet markdown, cut to its first lines; a tap lets it run to its end. */
@Composable
private fun ClippedThought(text: String, lines: Int, env: MarkdownEnv) {
    if (lines == Int.MAX_VALUE) {
        MarkdownView(text, env, voice = MarkdownVoice.Thought, size = TypeSize.caption)
    } else {
        Text(text, style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.railInk), maxLines = lines, overflow = TextOverflow.Ellipsis)
    }
}

/** Lines a settled thought shows before it is cut. @provenance design */
private const val THOUGHT_LINES = 2

/** Lines the live thought's window shows. @provenance design */
private const val LIVE_THOUGHT_LINES = 6

private val SHEET_MAX_HEIGHT = 560.dp
