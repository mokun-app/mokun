package app.mokun.companion.chat.info

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.FolderIndexProgress
import app.mokun.companion.R
import app.mokun.design.components.EmptyState
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.run.ContextUsage

/** The overview: what the chat is doing now, its plan, its files and what it read. Empty, it says what will show here. */
@Composable
internal fun OverviewPage(ui: InfoUi, onShowFiles: () -> Unit) {
    val context = ui.context?.takeIf { it.usedTokens > 0 }
    val quiet = ui.plan == null && ui.folder.chip() == null && ui.skills.isEmpty() && context == null && ui.sources.isEmpty()
    if (quiet && ui.files.files.isEmpty()) {
        EmptyState(stringResource(R.string.info_no_tasks), AppGlyphs.Check, Modifier.fillMaxSize(), stringResource(R.string.info_no_tasks_message))
        return
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Space.s16, vertical = Space.s8), verticalArrangement = Arrangement.spacedBy(Space.s12)) {
        StatusCard(ui, context)
        ui.plan?.let { PlanCard(it) }
        if (ui.files.files.isNotEmpty()) DisclosureRow(stringResource(R.string.info_files), ui.files.files.size, onShowFiles, Modifier.testTag("InfoFilesRow"))
        if (ui.sources.isNotEmpty()) SourcesCard(ui.sources)
    }
}

/** The chips and the context window in one card, as the iPhone's run status strip. */
@Composable
private fun StatusCard(ui: InfoUi, context: ContextUsage?) {
    val chips = statusChips(ui)
    if (chips.isEmpty() && context == null) return
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.bubble)
    Column(Modifier.fillMaxWidth().background(colors.panelBackground, shape).border(1.dp, colors.borderSoft, shape).padding(Space.s14), verticalArrangement = Arrangement.spacedBy(Space.s10)) {
        if (chips.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalArrangement = Arrangement.spacedBy(Space.s8)) { chips.forEach { ChipView(it) } }
        context?.let { ContextRow(it) }
    }
}

@Composable
private fun statusChips(ui: InfoUi): List<Chip> {
    return buildList {
        ui.folder.chip()?.let { add(Chip(AppGlyphs.PauseCircle.takeIf { _ -> ui.folder?.stage == "paused" } ?: AppGlyphs.Folder, it.first, it.first, it.second)) }
        if (ui.skills.isNotEmpty()) add(Chip(AppGlyphs.Bolt, ui.skills.joinToString(", "), ui.skills.joinToString(", "), false))
    }
}

private data class Chip(val glyph: Int, val text: String, val description: String, val warn: Boolean)

@Composable
private fun ChipView(chip: Chip) {
    val colors = MokunTheme.colors
    val tint = if (chip.warn) colors.warning else colors.inkSecondary
    Row(
        Modifier.background(colors.panelBackground, CircleShape).border(1.dp, colors.borderSoft, CircleShape).padding(horizontal = Space.s8, vertical = Space.s4).clearAndSetSemantics { contentDescription = chip.description },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s4),
    ) {
        MokunIcon(chip.glyph, null, size = IconSize.caption, tint = tint)
        Text(chip.text, style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, tint), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** The folder chip's words and whether they warn, null when the index has nothing to say. */
@Composable
private fun FolderIndexProgress?.chip(): Pair<String, Boolean>? {
    val p = this ?: return null
    val searchable = p.searchableFiles.toString()
    val total = p.totalFiles.toString()
    return when (p.stage) {
        "scanning", "extracting", "embedding" -> {
            val minutes = p.etaSeconds?.takeIf { it >= SECONDS_PER_MINUTE }?.let { (it + SECONDS_PER_MINUTE / 2) / SECONDS_PER_MINUTE }
            stringResource(R.string.info_folder_progress, searchable, total) + (minutes?.let { " · " + stringResource(R.string.info_folder_eta, it) } ?: "") to false
        }
        "paused" -> stringResource(R.string.info_folder_paused, searchable, total) to false
        "error" -> stringResource(R.string.info_folder_error) to true
        else -> null
    }
}

private const val SECONDS_PER_MINUTE = 60

@Composable
private fun ContextRow(usage: ContextUsage) {
    val colors = MokunTheme.colors
    val tint = when {
        usage.level == ContextUsage.Level.CRITICAL -> colors.danger
        usage.windowAssumed || usage.level == ContextUsage.Level.ELEVATED -> colors.warning
        else -> colors.success
    }
    val summary = stringResource(R.string.info_context_summary, usage.compactLabel.substringBefore(" /"), usage.percent)
    Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { }, verticalArrangement = Arrangement.spacedBy(Space.s4)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s12)) {
            Ring(usage.fraction.toFloat(), tint)
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.info_context_window), style = MokunText.chrome(TypeSize.body, FontWeight.Medium))
                Text(summary, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
            }
        }
        if (usage.windowAssumed) Text(stringResource(R.string.info_context_assumed), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted))
    }
}

@Composable
private fun Ring(fraction: Float, tint: Color) {
    val track = tint.copy(alpha = RING_TRACK_ALPHA)
    androidx.compose.foundation.Canvas(Modifier.size(Space.s28)) {
        val stroke = androidx.compose.ui.graphics.drawscope.Stroke(width = RING_WIDTH.dp.toPx(), cap = androidx.compose.ui.graphics.StrokeCap.Round)
        val inset = stroke.width / 2
        val arc = androidx.compose.ui.geometry.Size(size.width - stroke.width, size.height - stroke.width)
        drawArc(track, 0f, FULL_TURN, false, androidx.compose.ui.geometry.Offset(inset, inset), arc, style = stroke)
        drawArc(tint, START_ANGLE, FULL_TURN * fraction, false, androidx.compose.ui.geometry.Offset(inset, inset), arc, style = stroke)
    }
}

/** Opacity of the ring's unfilled track. @provenance design */
private const val RING_TRACK_ALPHA = 0.22f
private const val RING_WIDTH = 3
private const val FULL_TURN = 360f
private const val START_ANGLE = -90f

@Composable
private fun PlanCard(plan: PlanUi) {
    val colors = MokunTheme.colors
    var open by remember { mutableStateOf(false) }
    val state = stringResource(if (open) R.string.info_expanded else R.string.info_collapsed)
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(Radius.bubble)).background(colors.panelBackground).border(1.dp, colors.borderSoft, RoundedCornerShape(Radius.bubble))) {
        Row(
            Modifier.fillMaxWidth().clickable(role = Role.Button) { open = !open }.semantics { stateDescription = state }.padding(Space.s12).testTag("InfoPlan"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s8),
        ) {
            Text(stringResource(R.string.info_plan), style = MokunText.chrome(TypeSize.body, FontWeight.Medium))
            if (!open) Text(listOfNotNull(plan.progress.progressLabel, plan.current).joinToString(" · "), Modifier.weight(1f), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary), maxLines = 1, overflow = TextOverflow.Ellipsis) else Box(Modifier.weight(1f))
            MokunIcon(if (open) AppGlyphs.CaretDown else AppGlyphs.CaretRight, null, size = IconSize.toolbar, tint = colors.inkMuted)
        }
        if (open) {
            Bar(plan.progress.completedCount, plan.progress.totalCount)
            Column(Modifier.padding(Space.s12), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
                plan.todos.forEachIndexed { i, todo -> TodoRow(todo.content, plan.progress.statuses.getOrElse(i) { todo.status }) }
            }
        }
    }
}

@Composable
private fun Bar(done: Int, total: Int) {
    val colors = MokunTheme.colors
    Box(Modifier.fillMaxWidth().padding(horizontal = Space.s12).height(Space.s4).clip(CircleShape).background(colors.borderSoft)) {
        if (total > 0) Box(Modifier.fillMaxWidth(done.toFloat() / total).height(Space.s4).background(colors.success))
    }
}

@Composable
private fun TodoRow(content: String, status: String) {
    val colors = MokunTheme.colors
    val settled = status == "completed" || status == "cancelled"
    val label = stringResource(
        when (status) {
            "completed" -> R.string.info_todo_done
            "in_progress" -> R.string.info_running
            "cancelled" -> R.string.info_todo_dropped
            else -> R.string.info_todo_open
        },
    )
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { stateDescription = label }, horizontalArrangement = Arrangement.spacedBy(Space.s10), verticalAlignment = Alignment.Top) {
        Box(Modifier.padding(top = Space.s2).size(IconSize.control), contentAlignment = Alignment.Center) {
            when (status) {
                "completed" -> MokunIcon(AppGlyphs.Check, null, size = IconSize.control, tint = colors.success)
                "in_progress" -> Box(Modifier.size(Space.s8).background(colors.accent, CircleShape))
                else -> Box(Modifier.size(Space.s10).border(1.5.dp, colors.inkMuted, CircleShape))
            }
        }
        Text(
            content,
            Modifier.weight(1f),
            style = MokunText.chrome(TypeSize.label, color = if (settled) colors.inkMuted else colors.ink).copy(textDecoration = if (settled) androidx.compose.ui.text.style.TextDecoration.LineThrough else null),
        )
    }
}

@Composable
internal fun DisclosureRow(title: String, count: Int, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(Radius.bubble)).background(colors.panelBackground).border(1.dp, colors.borderSoft, RoundedCornerShape(Radius.bubble))
            .clickable(role = Role.Button, onClick = onClick).padding(Space.s12),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        Text(title, Modifier.weight(1f), style = MokunText.chrome(TypeSize.body))
        Text(count.toString(), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
        MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.toolbar, tint = colors.inkMuted)
    }
}

@Composable
private fun SourcesCard(sources: List<ChatSource>) {
    val colors = MokunTheme.colors
    var open by remember { mutableStateOf(false) }
    val uri = androidx.compose.ui.platform.LocalUriHandler.current
    val shape = RoundedCornerShape(Radius.bubble)
    Column(Modifier.fillMaxWidth().clip(shape).background(colors.panelBackground).border(1.dp, colors.borderSoft, shape)) {
        Row(Modifier.fillMaxWidth().clickable(role = Role.Button) { open = !open }.padding(Space.s12), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
            Text(stringResource(R.string.info_sources), Modifier.weight(1f), style = MokunText.chrome(TypeSize.body, FontWeight.Medium))
            Text(sources.size.toString(), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
            MokunIcon(if (open) AppGlyphs.CaretDown else AppGlyphs.CaretRight, null, size = IconSize.toolbar, tint = colors.inkMuted)
        }
        if (open) sources.forEach { source ->
            Row(
                Modifier.fillMaxWidth().let { if (source.opensInBrowser) it.clickable(role = Role.Button) { uri.openUri(source.url) } else it }.padding(horizontal = Space.s12, vertical = Space.s8),
                horizontalArrangement = Arrangement.spacedBy(Space.s8),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                MokunIcon(if (source.opensInBrowser) AppGlyphs.Link else AppGlyphs.Folder, null, size = IconSize.toolbar, tint = colors.inkMuted)
                Text(source.title, Modifier.weight(1f), style = MokunText.chrome(TypeSize.label, color = if (source.opensInBrowser) colors.accent else colors.ink), maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
