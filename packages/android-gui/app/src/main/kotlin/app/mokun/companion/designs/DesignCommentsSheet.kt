package app.mokun.companion.designs

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.design.components.ChromeButton
import app.mokun.design.components.MokunSheet
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** The page's open comments, and a field to add one: saving it sends it to Mokun. */
@Composable
internal fun DesignCommentsSheet(state: CommentsUi, model: DesignCommentsModel, onDismiss: () -> Unit) {
    var draft by remember { mutableStateOf("") }
    MokunSheet(onDismiss) {
        Column(Modifier.imePadding().navigationBarsPadding().testTag("DesignCommentsSheet")) {
            Text(stringResource(R.string.designs_comments), Modifier.padding(horizontal = Space.s20, vertical = Space.s8), style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold))
            val open = state.comments.open
            if (open.isEmpty()) {
                Text(stringResource(R.string.designs_no_comments), Modifier.padding(horizontal = Space.s20, vertical = Space.s12), style = MokunText.chrome(TypeSize.body, color = MokunTheme.colors.inkMuted))
            } else {
                LazyColumn(Modifier.heightIn(max = MAX_LIST_HEIGHT)) {
                    items(open, key = { it.id }) { CommentRow(it, canResend = !state.sending) { model.resend(it) } }
                }
            }
            state.failure?.let {
                Text(
                    stringResource(if (it == Failure.NotSaved) R.string.designs_not_saved else R.string.designs_not_sent),
                    Modifier.padding(horizontal = Space.s20, vertical = Space.s4),
                    style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.danger),
                )
            }
            Composer(draft, { draft = it }, state.sending) { model.submit(draft) { draft = "" } }
        }
    }
}

@Composable
private fun Composer(draft: String, onChange: (String) -> Unit, sending: Boolean, onSend: () -> Unit) {
    val canSend = draft.isNotBlank() && !sending
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s16, vertical = Space.s8), horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.Bottom) {
        MokunTextField(draft, onChange, stringResource(R.string.designs_comment_hint), Modifier.weight(1f).testTag("DesignCommentField"), singleLine = false)
        if (sending) {
            CircularProgressIndicator(Modifier.padding(Space.s12).size(IconSize.large), strokeWidth = Space.s2, color = MokunTheme.colors.inkMuted)
        } else if (canSend) {
            ChromeButton(AppGlyphs.CaretRight, stringResource(R.string.designs_send_to_mokun), onSend, Modifier.testTag("DesignCommentSend"))
        }
    }
}

@Composable
private fun CommentRow(comment: DesignComment, canResend: Boolean, onResend: () -> Unit) {
    val colors = MokunTheme.colors
    Column(Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s8), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
        Text(comment.text, style = MokunText.chrome(TypeSize.body))
        Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
            Text(if (comment.fromMokun) "Mokun" else stringResource(R.string.designs_you), style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary))
            if (comment.isSent) {
                Text(stringResource(R.string.designs_sent), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted))
            } else if (!comment.fromMokun && canResend) {
                Text(stringResource(R.string.designs_resend), Modifier.testTag("DesignCommentResend").defaultMinSize(minHeight = TouchTarget).clickable(role = Role.Button, onClick = onResend).wrapContentHeight(Alignment.CenterVertically), style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, colors.accent))
            }
        }
    }
}

private val MAX_LIST_HEIGHT = 320.dp
