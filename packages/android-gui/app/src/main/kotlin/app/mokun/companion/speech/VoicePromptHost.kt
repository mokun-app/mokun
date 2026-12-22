package app.mokun.companion.speech

import android.text.format.Formatter
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.FloatingSurface
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunDialog
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.speech.SpeechModelStore

/**
 * The questions and the progress of the voice: the model terms before the first use, the yes before a big
 * download, and a strip with the progress of a download that runs. [onCancelDownload] ends what asked for the voice.
 */
@Composable
internal fun VoicePromptHost(hub: VoiceHub, onCancelDownload: () -> Unit) {
    val prompt by hub.prompts.current.collectAsState()
    val activity by hub.store.activity.collectAsState()
    when (val asked = prompt) {
        is VoicePrompt.Consent -> ConsentDialog(asked, hub.prompts::answer)
        is VoicePrompt.Download -> DownloadDialog(asked, hub.prompts::answer)
        null -> Unit
    }
    activity?.let { DownloadStrip(it, onCancelDownload) }
}

@Composable
private fun DownloadDialog(prompt: VoicePrompt.Download, answer: (Boolean) -> Unit) {
    val size = Formatter.formatFileSize(LocalContext.current, prompt.bytes)
    MokunDialog(
        title = stringResource(R.string.voice_download_title),
        message = stringResource(R.string.voice_download_message, size),
        confirmLabel = stringResource(R.string.speech_download),
        dismissLabel = stringResource(R.string.action_cancel),
        onConfirm = { answer(true) },
        onDismiss = { answer(false) },
    )
}

/** The terms come in the computer's own words and version; the person reads them or goes on. */
@Composable
private fun ConsentDialog(prompt: VoicePrompt.Consent, answer: (Boolean) -> Unit) {
    var reading by remember { mutableStateOf(false) }
    val colors = MokunTheme.colors
    MokunDialog(
        title = prompt.terms.title,
        confirmLabel = stringResource(R.string.voice_consent_accept),
        dismissLabel = stringResource(R.string.action_cancel),
        onConfirm = { answer(true) },
        onDismiss = { answer(false) },
        body = {
            Column(Modifier.testTag("VoiceConsent"), verticalArrangement = Arrangement.spacedBy(Space.s12)) {
                Text(stringResource(R.string.voice_consent_intro), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
                if (reading) {
                    Column(Modifier.heightIn(max = TERMS_MAX_HEIGHT).verticalScroll(rememberScrollState())) {
                        Text(prompt.terms.text, style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary))
                    }
                } else {
                    MokunButton(stringResource(R.string.voice_consent_read), { reading = true }, look = ButtonLook.Quiet)
                }
            }
        },
    )
}

/** What moved so far, and a way out; it sits at the top and takes no touches but its own. */
@Composable
private fun DownloadStrip(activity: SpeechModelStore.Activity, onCancel: () -> Unit) {
    val context = LocalContext.current
    val colors = MokunTheme.colors
    val label = if (activity.isChecking) {
        stringResource(R.string.voice_preparing)
    } else {
        stringResource(
            R.string.voice_downloading,
            Formatter.formatFileSize(context, activity.receivedBytes), Formatter.formatFileSize(context, activity.totalBytes),
        )
    }
    Popup(alignment = Alignment.TopCenter, properties = PopupProperties(focusable = false)) {
        FloatingSurface(RoundedCornerShape(Radius.card), Modifier.padding(horizontal = Space.s16, vertical = Space.s20).testTag("VoiceDownload")) {
            Column(Modifier.fillMaxWidth().padding(start = Space.s16, top = Space.s8, end = Space.s8, bottom = Space.s8)) {
                Text(label, style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s12)) {
                    if (activity.isChecking) {
                        LinearProgressIndicator(Modifier.weight(1f), color = colors.accent, trackColor = colors.borderSoft)
                    } else {
                        LinearProgressIndicator({ activity.fraction }, Modifier.weight(1f), color = colors.accent, trackColor = colors.borderSoft)
                    }
                    MokunButton(stringResource(R.string.action_cancel), onCancel, look = ButtonLook.Quiet)
                }
            }
        }
    }
}

private val TERMS_MAX_HEIGHT = 260.dp
