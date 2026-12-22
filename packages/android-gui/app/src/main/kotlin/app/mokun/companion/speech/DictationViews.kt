package app.mokun.companion.speech

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.components.breathAlpha
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Opacity
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.speech.DictationProblem

/**
 * The microphone beside the composer's field: a tap starts dictation, a tap on the active one stops it.
 * While it listens the microphone stays and turns red and breathes, so the button never changes shape.
 */
@Composable
internal fun DictationButton(ui: DictationUi, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    val active = ui.state.active
    val label = stringResource(if (active) R.string.speech_stop_dictation else R.string.speech_dictate)
    Box(
        modifier
            .size(TouchTarget)
            .clip(CircleShape)
            .clickable(role = Role.Button, onClick = ui.toggle)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        MokunIcon(
            SpeechGlyphs.Microphone, null,
            modifier = if (active) Modifier.alpha(breathAlpha(softest = Opacity.dimmed)) else Modifier,
            size = IconSize.empty,
            tint = if (active) colors.danger else colors.ink,
        )
    }
}

/** Why dictation did not start or stopped, in one line, with the one thing that can be done about it. */
@Composable
internal fun DictationNotice(ui: DictationUi, modifier: Modifier = Modifier) {
    val problem = ui.state.problem ?: return
    val text = when (problem) {
        is DictationProblem.PermissionDenied -> stringResource(R.string.speech_mic_denied)
        DictationProblem.NoOnDeviceRecognizer -> stringResource(R.string.speech_no_recognizer)
        is DictationProblem.LanguageMissing -> stringResource(R.string.speech_language_missing, problem.languageTag)
        DictationProblem.NoMicrophone -> stringResource(R.string.speech_no_microphone)
        DictationProblem.Failed -> stringResource(R.string.speech_dictation_stopped)
    }
    Row(
        modifier.fillMaxWidth().padding(horizontal = Space.s16, vertical = Space.s8),
        horizontalArrangement = Arrangement.spacedBy(Space.s8),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text, Modifier.weight(1f), style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.warning))
        when {
            problem is DictationProblem.PermissionDenied && problem.permanently ->
                MokunButton(stringResource(R.string.action_open_settings), ui.openSettings, look = ButtonLook.Quiet)
            problem is DictationProblem.LanguageMissing ->
                MokunButton(stringResource(R.string.speech_download), { ui.download() }, look = ButtonLook.Quiet)
        }
    }
}
