package app.mokun.companion.chat.transcript

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.ChatMessage
import app.mokun.companion.R
import app.mokun.companion.chat.markdown.LocalReadingActions
import app.mokun.companion.chat.markdown.MarkdownEnv
import app.mokun.companion.chat.markdown.MarkdownView
import app.mokun.design.components.onLongPress
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.LocalChatTextSize
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.markdown.CitationMarkers

/** A sent message: its attachment chips above, its words in a bubble at the trailing edge. */
@Composable
internal fun UserMessage(message: ChatMessage, full: FullText?, generating: Boolean, actions: RowActions, onLoadFull: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    val colors = MokunTheme.colors
    Column(Modifier.fillMaxWidth().padding(start = Space.s48), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(Space.s6)) {
        AttachmentChips(TranscriptMessages.attachmentChips(message))
        val text = (full as? FullText.Loaded)?.text ?: message.text.orEmpty()
        if (text.isNotEmpty()) {
            val offered = readingActions(message, generating, actions)
            Box(Modifier.testTag("user-bubble")) {
                Text(
                    text,
                    style = MokunText.chrome(LocalChatTextSize.current),
                    modifier = Modifier
                        .background(colors.chromeFill, BUBBLE_SHAPE)
                        .onLongPress { menu = true }
                        .semantics { customActions = offered }
                        .padding(horizontal = Space.s14, vertical = Space.s10),
                )
                MessageMenuView(message, generating, menu, { menu = false }, actions)
            }
            if (message.textDeferred == true && full !is FullText.Loaded) FullTextControl(full, onLoadFull)
        }
    }
}

/** One flat fill with a single small corner at the trailing bottom. */
private val BUBBLE_SHAPE = RoundedCornerShape(topStart = Radius.composer, topEnd = Radius.composer, bottomStart = Radius.composer, bottomEnd = 6.dp)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AttachmentChips(chips: List<AttachmentChip>) {
    if (chips.isEmpty()) return
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s6, Alignment.End), verticalArrangement = Arrangement.spacedBy(Space.s6)) {
        chips.forEach { chip ->
            Row(
                Modifier.background(MokunTheme.colors.panelMuted, RoundedCornerShape(Radius.control)).padding(horizontal = Space.s10, vertical = Space.s6),
                horizontalArrangement = Arrangement.spacedBy(Space.s6),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                MokunIcon(if (chip.isImage) TranscriptGlyphs.stepIcons.getValue("image") else TranscriptGlyphs.stepIcons.getValue("document"), null, size = IconSize.control, tint = MokunTheme.colors.inkSecondary)
                Text(chip.name, style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkSecondary), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = CHIP_MAX_WIDTH))
            }
        }
    }
}

private val CHIP_MAX_WIDTH = 180.dp

/** "Show full message" for a body the wire cut to a preview; says what became of the read. */
@Composable
internal fun FullTextControl(full: FullText?, onLoad: () -> Unit) {
    val label = when (full) {
        FullText.Loading -> R.string.tr_loading_full_message
        FullText.Failed -> R.string.tr_full_message_failed
        else -> R.string.tr_show_full_message
    }
    Text(
        stringResource(label),
        style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, MokunTheme.colors.accent),
        modifier = Modifier.defaultMinSize(minHeight = TouchTarget).clickable(enabled = full != FullText.Loading, role = Role.Button, onClick = onLoad).padding(vertical = Space.s12),
    )
}

/** The answer's prose with its sources numbered; the long-press menu is the same as a bubble's. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun AssistantText(message: ChatMessage, full: FullText?, env: MarkdownEnv, generating: Boolean, actions: RowActions, onLoadFull: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    val raw = (full as? FullText.Loaded)?.text ?: message.text.orEmpty()
    if (raw.isEmpty()) return
    val text = remember(raw, message.citations) { CitationMarkers.linked(raw, message.citations.map { it.url }) }
    Box(Modifier.fillMaxWidth().onLongPress { menu = true }.testTag("assistant-text")) {
        CompositionLocalProvider(LocalReadingActions provides readingActions(message, generating, actions)) { MarkdownView(text, env) }
        MessageMenuView(message, generating, menu, { menu = false }, actions)
    }
    if (message.textDeferred == true && full !is FullText.Loaded) FullTextControl(full, onLoadFull)
    if (message.citations.isNotEmpty()) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s6), verticalArrangement = Arrangement.spacedBy(Space.s6)) {
            message.citations.forEachIndexed { index, source ->
                Text(
                    "${index + 1} · ${source.title?.takeIf { it.isNotBlank() } ?: app.mokun.kit.policy.RemoteImagePolicy.hostLabel(source.url)}",
                    style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.accent),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = CHIP_MAX_WIDTH).defaultMinSize(minHeight = TouchTarget).clickable(role = Role.Button) { env.onLink(source.url) }.padding(vertical = Space.s12),
                )
            }
        }
    }
}

/** The icon row under a finished answer: copy, read aloud, regenerate; the glyphs line up with the text's edge. */
@Composable
internal fun AnswerActions(message: ChatMessage, generating: Boolean, actions: RowActions) {
    Row(Modifier.offset(x = -(ACTION_SLOT - ACTION_GLYPH) / 2)) {
        ActionButton(TranscriptGlyphs.copy, stringResource(R.string.tr_copy)) { actions.copy(message) }
        actions.speak?.let { speak -> ActionButton(AppGlyphs.Speaker, stringResource(R.string.tr_read_aloud)) { speak(message) } }
        if (message.offers("regenerate", generating)) ActionButton(TranscriptGlyphs.regenerate, stringResource(R.string.tr_regenerate)) { actions.regenerate(message) }
    }
}

/** One icon's slot: narrower than the touch target so the glyphs sit close, the full height kept. @provenance design */
private val ACTION_SLOT = 32.dp

/** Drawn a step over the iPhone's 14 pt: this icon font fills less of its box. @provenance design */
private val ACTION_GLYPH = 18.dp

@Composable
private fun ActionButton(glyph: Int, description: String, onClick: () -> Unit) {
    Box(Modifier.size(ACTION_SLOT, TouchTarget).clickable(role = Role.Button, onClick = onClick), contentAlignment = Alignment.Center) {
        MokunIcon(glyph, description, size = ACTION_GLYPH, tint = MokunTheme.colors.inkMuted)
    }
}
