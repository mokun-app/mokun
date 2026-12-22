package app.mokun.companion.chat.composer

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.companion.chat.transcript.TranscriptGlyphs
import app.mokun.design.components.MokunDialog
import app.mokun.design.components.MokunMenu
import app.mokun.design.components.MokunMenuItem
import app.mokun.design.components.MokunTextField
import app.mokun.design.components.keyedItems
import app.mokun.design.components.onLongPress
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** The files waiting for the send, one chip each. A limited one explains itself on tap. */
@Composable
internal fun AttachmentChips(chips: List<AttachmentChip>, onRemove: (String) -> Unit, onTap: (AttachmentChip) -> Unit) {
    val colors = MokunTheme.colors
    LazyRow(horizontalArrangement = Arrangement.spacedBy(Space.s6)) {
        keyedItems(chips, key = { it.id }) { chip ->
            val shape = RoundedCornerShape(CHIP_RADIUS)
            Row(
                Modifier
                    .heightIn(min = TouchTarget)
                    .background(colors.chromeFill, shape)
                    .border(BorderStroke(1.dp, colors.borderSoft), shape)
                    .clickable(enabled = chip.limitation != null, role = Role.Button) { onTap(chip) }
                    .padding(start = Space.s10),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Space.s6),
            ) {
                MokunIcon(chipGlyph(chip.shape), null, size = IconSize.caption, tint = colors.inkSecondary)
                Text(chip.label, style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary), maxLines = 1, overflow = TextOverflow.MiddleEllipsis, modifier = Modifier.widthIn(max = 160.dp))
                if (chip.limited) MokunIcon(AppGlyphs.Warning, stringResource(R.string.composer_limited), size = IconSize.caption, tint = colors.danger)
                val remove = stringResource(R.string.composer_remove_named, chip.label)
                Row(
                    Modifier.heightIn(min = TouchTarget).clickable(role = Role.Button) { onRemove(chip.id) }.semantics { contentDescription = remove }.padding(horizontal = Space.s10),
                    verticalAlignment = Alignment.CenterVertically,
                ) { MokunIcon(ComposerGlyphs.XCircle, null, size = IconSize.control, tint = colors.inkMuted) }
            }
        }
    }
}

private fun chipGlyph(shape: ChipShape): Int = when (shape) {
    ChipShape.Image -> ComposerGlyphs.Image
    else -> ComposerGlyphs.File
}

/** The banner above the field while a message is being edited. */
@Composable
internal fun EditingBanner(onCancel: () -> Unit) {
    val colors = MokunTheme.colors
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s6)) {
        MokunIcon(AppGlyphs.Rename, null, size = IconSize.caption, tint = colors.inkSecondary)
        Text(stringResource(R.string.composer_editing), style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, colors.inkSecondary), modifier = Modifier.weight(1f))
        Text(
            stringResource(R.string.composer_cancel),
            style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary),
            modifier = Modifier.heightIn(min = TouchTarget).clickable(role = Role.Button, onClick = onCancel).padding(horizontal = Space.s8),
        )
    }
}

/** The one line of what did not work; a tap clears it. */
@Composable
internal fun NoticeRow(notice: ComposerNotice, kind: HostKind, onDismiss: () -> Unit) {
    val context = LocalContext.current
    Text(
        notice.text(context, kind),
        style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.danger),
        modifier = Modifier.fillMaxWidth().heightIn(min = TouchTarget).clickable(role = Role.Button, onClick = onDismiss).testTag("ComposerNotice").padding(vertical = Space.s4),
    )
}

/** The follow-ups waiting for the running turn. The computer owns the queue; this only asks. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun QueueList(
    rows: List<QueueRow>,
    refusal: QueueRefusal?,
    kind: HostKind,
    onSteer: (QueueRow) -> Unit,
    onRemove: (QueueRow) -> Unit,
    onClear: () -> Unit,
    onEdit: (QueueRow, String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MokunTheme.colors
    val context = LocalContext.current
    var editing by remember { mutableStateOf<QueueRow?>(null) }
    var editText by rememberSaveable { mutableStateOf("") }
    Column(modifier.fillMaxWidth().padding(horizontal = Space.s16, vertical = Space.s6), verticalArrangement = Arrangement.spacedBy(Space.s6)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s6)) {
            MokunIcon(AppGlyphs.Clock, null, size = IconSize.caption, tint = colors.inkSecondary)
            Text(
                if (rows.size == 1) stringResource(R.string.composer_queue_one) else pluralStringResource(R.plurals.composer_queue_many, rows.size, rows.size),
                style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, colors.inkSecondary),
                modifier = Modifier.weight(1f),
            )
            if (rows.size > 1) {
                val all = stringResource(R.string.composer_queue_remove_all)
                Text(
                    stringResource(R.string.composer_queue_clear),
                    style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, colors.inkSecondary),
                    modifier = Modifier.heightIn(min = TouchTarget).clickable(role = Role.Button, onClick = onClear).clearAndSetSemantics { contentDescription = all }.padding(horizontal = Space.s8),
                )
            }
        }
        rows.forEach { row -> QueueRowView(row, onSteer, onRemove, { editText = row.text; editing = row }, { copyText(context, row.text) }) }
        refusal?.let { Text(steerRefusalText(context, it.reason, kind), style = MokunText.chrome(TypeSize.caption, color = colors.danger)) }
    }
    editing?.let { target ->
        MokunDialog(
            title = stringResource(R.string.composer_queue_edit),
            confirmLabel = stringResource(R.string.composer_save),
            dismissLabel = stringResource(R.string.composer_cancel),
            onConfirm = { editing = null; onEdit(target, editText) },
            onDismiss = { editing = null },
            body = { MokunTextField(editText, { editText = it }, stringResource(R.string.composer_message), singleLine = false, radius = Radius.control) },
        )
    }
}

@Composable
private fun QueueRowView(row: QueueRow, onSteer: (QueueRow) -> Unit, onRemove: (QueueRow) -> Unit, onEdit: () -> Unit, onCopy: () -> Unit) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.control)
    var menu by remember { mutableStateOf(false) }
    val offered = listOfNotNull(
        CustomAccessibilityAction(stringResource(R.string.composer_edit)) { onEdit(); true }.takeIf { row.canEdit },
        CustomAccessibilityAction(stringResource(R.string.composer_copy)) { onCopy(); true },
    )
    Row(
        Modifier
            .fillMaxWidth()
            .background(colors.panelBackground, shape)
            .border(BorderStroke(1.dp, colors.borderSoft), shape)
            .onLongPress { menu = true }
            .semantics(mergeDescendants = true) { customActions = offered }
            .padding(start = Space.s10),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        if (row.hasAttachments) MokunIcon(ComposerGlyphs.Paperclip, stringResource(R.string.composer_has_attachments), size = IconSize.caption, tint = colors.inkMuted)
        Column(Modifier.weight(1f).padding(vertical = Space.s6), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(row.text, style = MokunText.chrome(TypeSize.label), maxLines = 2, overflow = TextOverflow.Ellipsis)
            row.blockedCaption?.let { Text(it, style = MokunText.chrome(TypeSize.badge, color = colors.inkSecondary), maxLines = 2, overflow = TextOverflow.Ellipsis) }
        }
        if (row.steering) {
            Row(horizontalArrangement = Arrangement.spacedBy(Space.s4), verticalAlignment = Alignment.CenterVertically) {
                MokunIcon(ComposerGlyphs.ArrowBend, null, size = IconSize.caption, tint = colors.inkSecondary)
                Text(stringResource(R.string.composer_steering), style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, colors.inkSecondary))
            }
        } else {
            val hint = stringResource(if (row.steerable) R.string.composer_steer_hint else R.string.composer_steer_unavailable)
            val steerLabel = stringResource(R.string.composer_steer_into)
            Row(
                Modifier
                    .heightIn(min = TouchTarget)
                    .clickable(enabled = row.canSteer, role = Role.Button) { onSteer(row) }
                    .clearAndSetSemantics { contentDescription = "$steerLabel. $hint" }
                    .padding(horizontal = Space.s8),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Space.s4),
            ) {
                MokunIcon(ComposerGlyphs.ArrowBend, null, size = IconSize.caption, tint = if (row.canSteer) colors.ink else colors.inkMuted)
                Text(stringResource(R.string.composer_steer), style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, if (row.canSteer) colors.ink else colors.inkMuted))
            }
        }
        val remove = stringResource(R.string.composer_queue_remove)
        Row(Modifier.heightIn(min = TouchTarget).clickable(role = Role.Button) { onRemove(row) }.semantics { contentDescription = remove }.padding(horizontal = Space.s12), verticalAlignment = Alignment.CenterVertically) {
            MokunIcon(AppGlyphs.Close, null, size = IconSize.caption, tint = colors.inkSecondary)
        }
        MokunMenu(menu, { menu = false }) {
            if (row.canEdit) MokunMenuItem(stringResource(R.string.composer_edit), { menu = false; onEdit() }, glyph = AppGlyphs.Pencil)
            MokunMenuItem(stringResource(R.string.composer_copy), { menu = false; onCopy() }, glyph = TranscriptGlyphs.copy)
        }
    }
}

private fun copyText(context: Context, text: String) {
    (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText(null, text))
}

/** A chip's corner; fully round for a capsule. @provenance design */
private val CHIP_RADIUS = 24.dp
