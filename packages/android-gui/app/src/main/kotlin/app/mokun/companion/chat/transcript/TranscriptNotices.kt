package app.mokun.companion.chat.transcript

import androidx.compose.ui.unit.dp
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import app.mokun.client.wire.ChatMessage
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.merge.EmailDraftFields
import app.mokun.kit.run.GenerationNotice
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** Why the last run failed or stopped: a title the runtime wrote or a stock one, then its detail. */
@Composable
internal fun NoticeRow(notice: GenerationNotice, canResume: Boolean, onContinue: () -> Unit) {
    val colors = MokunTheme.colors
    val failed = notice.kind == GenerationNotice.Kind.FAILED
    val tint = if (failed) colors.danger else colors.inkSecondary
    val shape = RoundedCornerShape(Radius.control)
    val title = notice.title ?: stringResource(if (failed) R.string.tr_response_failed else R.string.tr_stopped)
    Column(
        Modifier.fillMaxWidth().background(colors.panelBackground, shape).border(1.dp, colors.borderSoft, shape).padding(Space.s12),
        verticalArrangement = Arrangement.spacedBy(Space.s6),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
            MokunIcon(noticeGlyph(notice.icon), null, size = IconSize.toolbar, tint = tint)
            Text(title, style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold, tint))
        }
        notice.detail?.takeIf { it.isNotBlank() }?.let { Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary)) }
        if (canResume) MokunButton(stringResource(R.string.tr_continue), onContinue, look = ButtonLook.Bordered)
    }
}

private fun noticeGlyph(icon: String?): Int = when (icon) {
    "offline" -> AppGlyphs.WifiSlash
    "unloaded" -> AppGlyphs.BoltSlash
    else -> AppGlyphs.Warning
}

/** "Conversation · N min." above the first message of a spoken conversation. */
@Composable
internal fun TalkDivider(minutes: Int) {
    Text(
        stringResource(R.string.tr_conversation_minutes, minutes),
        style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, MokunTheme.colors.inkMuted),
        modifier = Modifier.fillMaxWidth().padding(vertical = Space.s8),
        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
    )
}

/** A draft e-mail: its addressees, subject and body read-only, with a way into the mail app. */
@Composable
internal fun EmailDraftCard(message: ChatMessage, onOpenMail: (String) -> Unit) {
    val draft = message.emailDraft ?: return
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.control)
    fun list(key: String) = (draft[key] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
    fun text(key: String) = (draft[key] as? JsonPrimitive)?.contentOrNull.orEmpty()
    val to = EmailDraftFields.recipientText(list("to"))
    val mailto = text("mailtoUrl")
    Column(
        Modifier.fillMaxWidth().background(colors.panelBackground, shape).border(1.dp, colors.borderSoft, shape).padding(Space.s12),
        verticalArrangement = Arrangement.spacedBy(Space.s6),
    ) {
        Text(stringResource(R.string.tr_email_draft), style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, colors.inkSecondary))
        if (to.isNotEmpty()) Text(to, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
        Text(text("subject"), style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold))
        Text(text("body"), style = MokunText.chrome(TypeSize.label), maxLines = BODY_LINES, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        if (mailto.isNotEmpty()) MokunButton(stringResource(R.string.tr_open_in_mail), { onOpenMail(mailto) }, look = ButtonLook.Bordered)
    }
}

/** Lines of the body the card shows. @provenance design */
private const val BODY_LINES = 8
