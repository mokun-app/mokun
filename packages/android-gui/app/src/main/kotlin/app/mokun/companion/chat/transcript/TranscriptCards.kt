package app.mokun.companion.chat.transcript

import androidx.compose.ui.unit.dp
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.HorizontalDivider
import androidx.compose.ui.draw.clip
import app.mokun.design.components.MokunMenu
import app.mokun.design.components.MokunMenuItem
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.wire.TurnFilesChangedFile
import app.mokun.client.wire.TurnFilesChangedSummary
import app.mokun.companion.R
import app.mokun.companion.chat.rail.DiffStat
import app.mokun.companion.chat.rail.Muted
import app.mokun.design.components.BreathingDot
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.run.CompactionCheckpoint
import app.mokun.kit.run.CompactionDividerDisplay
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject


/** The files a turn changed, with their line counts; with [onRevert] each file's menu may undo it on its own. */
@Composable
internal fun FilesChangedCard(summary: TurnFilesChangedSummary, onOpenFile: (String) -> Unit, onRevert: ((TurnFilesChangedFile) -> Unit)?) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.bubble)
    Column(Modifier.fillMaxWidth().background(colors.panelBackground, shape).border(1.dp, colors.borderSoft, shape).clip(shape)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = Space.s12, vertical = Space.s10), verticalAlignment = Alignment.CenterVertically) {
            Text(
                pluralStringResource(R.plurals.tr_files_changed, summary.files.size, summary.files.size),
                style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, colors.inkMuted),
                modifier = Modifier.weight(1f),
            )
            DiffStat(summary.totalAdditions, summary.totalDeletions)
        }
        HorizontalDivider(thickness = 1.dp, color = colors.borderSoft.copy(alpha = 0.6f))
        summary.files.forEachIndexed { index, file ->
            FileRow(file, onOpenFile, onRevert)
            if (index < summary.files.size - 1) HorizontalDivider(Modifier.padding(start = Space.s40), thickness = 1.dp, color = colors.borderSoft.copy(alpha = 0.6f))
        }
    }
}

@Composable
private fun FileRow(file: TurnFilesChangedFile, onOpenFile: (String) -> Unit, onRevert: ((TurnFilesChangedFile) -> Unit)?) {
    val colors = MokunTheme.colors
    Row(
        Modifier.fillMaxWidth().padding(start = Space.s12, end = if (onRevert == null) Space.s12 else Space.s0, top = Space.s6, bottom = Space.s6),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s10),
    ) {
        Row(
            Modifier.weight(1f).defaultMinSize(minHeight = TouchTarget).clickable { onOpenFile(file.path) }.semantics { role = Role.Button },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s10),
        ) {
            Box(Modifier.widthIn(min = Space.s16), contentAlignment = Alignment.Center) {
                MokunIcon(TranscriptGlyphs.forFile(file.path), null, size = IconSize.toolbar, tint = colors.inkMuted)
            }
            Text(file.displayName, style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary), maxLines = 1, overflow = TextOverflow.MiddleEllipsis, modifier = Modifier.weight(1f, fill = false))
        }
        DiffStat(file.additions, file.deletions)
        if (onRevert != null) FileMenu(file, onRevert)
    }
}

@Composable
private fun FileMenu(file: TurnFilesChangedFile, onRevert: (TurnFilesChangedFile) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Box(Modifier.size(TouchTarget).clickable { open = true }.semantics { role = Role.Button }, contentAlignment = Alignment.Center) {
            MokunIcon(AppGlyphs.More, stringResource(R.string.tr_file_actions), size = IconSize.large, tint = MokunTheme.colors.ink)
        }
        MokunMenu(open, { open = false }) {
            MokunMenuItem(stringResource(R.string.tr_file_undo), { open = false; onRevert(file) }, glyph = TranscriptGlyphs.restore, destructive = true)
        }
    }
}

/** What an answer still leaves open: todos not finished, checks that did not run; the words are the runtime's. */
@Composable
internal fun OpenWorkCard(card: JsonObject) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.control)
    val heading = (card["heading"] as? kotlinx.serialization.json.JsonPrimitive)?.content.orEmpty()
    val items = (card["items"] as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull { it as? JsonObject }
    val more = (card["more"] as? kotlinx.serialization.json.JsonPrimitive)?.content
    if (heading.isEmpty() && items.isEmpty()) return
    Column(
        Modifier.fillMaxWidth().background(colors.panelBackground, shape).border(1.dp, colors.borderSoft, shape).padding(Space.s10),
        verticalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        if (heading.isNotEmpty()) Text(heading, style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, colors.inkSecondary))
        items.forEach { item ->
            fun text(key: String) = (item[key] as? kotlinx.serialization.json.JsonPrimitive)?.content.orEmpty()
            val tone = when (text("status")) {
                "in_progress" -> colors.accent
                "unverified" -> colors.warning
                "completed" -> colors.success
                else -> null
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text("statusLabel"),
                    style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, tone ?: colors.inkSecondary),
                    modifier = Modifier.background((tone ?: colors.panelMuted).copy(alpha = if (tone == null) 1f else 0.14f), RoundedCornerShape(Radius.badge)).padding(horizontal = Space.s8, vertical = Space.s4),
                )
                Text(text("text"), style = MokunText.chrome(TypeSize.label))
            }
        }
        if (!more.isNullOrEmpty()) Muted(more)
    }
}

/** The line where the runtime folded the conversation so far; a completed one opens to what it kept. */
@Composable
internal fun CompactionRow(title: String, checkpoint: JsonObject) {
    val colors = MokunTheme.colors
    val display = remember(checkpoint) {
        runCatching { Json { ignoreUnknownKeys = true }.decodeFromJsonElement(CompactionCheckpoint.serializer(), checkpoint) }
            .getOrNull()?.let(CompactionDividerDisplay::of)
    }
    var open by remember { mutableStateOf(false) }
    val tint = if (display?.isFailed == true) colors.danger else colors.railInk
    Column(Modifier.fillMaxWidth().padding(vertical = Space.s4), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        val expandable = display?.isExpandable == true
        Row(
            Modifier.fillMaxWidth().defaultMinSize(minHeight = TouchTarget).let { if (expandable) it.clickable { open = !open }.semantics { role = Role.Button } else it },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s10),
        ) {
            Fade(leading = true, tint)
            Row(horizontalArrangement = Arrangement.spacedBy(Space.s6), verticalAlignment = Alignment.CenterVertically) {
                when {
                    display?.isRunning == true -> BreathingDot(colors.accent, IconSize.statusDot, null)
                    display?.isFailed == true -> MokunIcon(AppGlyphs.Warning, null, size = IconSize.tiny, tint = tint)
                }
                Text(title, style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, tint), textAlign = TextAlign.Center, maxLines = 2, modifier = Modifier.weight(1f, fill = false))
                if (expandable) MokunIcon(if (open) AppGlyphs.CaretDown else AppGlyphs.CaretRight, null, size = IconSize.tiny, tint = tint)
            }
            Fade(leading = false, tint)
        }
        if (open && display != null) CompactionCard(display)
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.Fade(leading: Boolean, tint: androidx.compose.ui.graphics.Color) {
    val colors = if (leading) listOf(androidx.compose.ui.graphics.Color.Transparent, tint.copy(alpha = 0.35f)) else listOf(tint.copy(alpha = 0.35f), androidx.compose.ui.graphics.Color.Transparent)
    Box(Modifier.weight(1f).height(1.dp).background(Brush.horizontalGradient(colors)))
}

@Composable
private fun CompactionCard(display: CompactionDividerDisplay) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.panel)
    Column(
        Modifier.fillMaxWidth().padding(horizontal = Space.s24).background(colors.panelBackground, shape).border(1.dp, colors.borderSoft, shape).padding(horizontal = Space.s16, vertical = Space.s12),
        verticalArrangement = Arrangement.spacedBy(Space.s10),
    ) {
        if (display.sections.isEmpty()) {
            display.summary?.let { Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary)) }
        } else {
            display.sections.forEach { section ->
                Column(verticalArrangement = Arrangement.spacedBy(Space.s4)) {
                    if (section.heading.isNotEmpty()) Text(section.heading, style = MokunText.chrome(TypeSize.badge, FontWeight.Medium, colors.railInk))
                    section.items.forEach { item ->
                        Text(item, style = if (section.code) MokunText.mono(TypeSize.badge, colors.inkSecondary) else MokunText.chrome(TypeSize.caption, color = colors.inkSecondary))
                    }
                }
            }
        }
    }
}
