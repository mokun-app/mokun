package app.mokun.companion.speech

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.design.components.MokunButton
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.speech.TalkState

private val ROUND = 52.dp

/** Mute, type instead and End, with the disclosure that the voice is synthetic under them. */
@Composable
internal fun TalkDock(state: TalkState, onMute: () -> Unit, onTypeInstead: () -> Unit, onEnd: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    Column(
        modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s8),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Space.s14),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.s14), verticalAlignment = Alignment.CenterVertically) {
            RoundButton(
                glyph = if (state.muted) SpeechGlyphs.MicrophoneSlash else SpeechGlyphs.Microphone,
                label = stringResource(if (state.muted) R.string.talk_unmute else R.string.talk_mute),
                active = state.muted,
                onClick = onMute,
            )
            RoundButton(SpeechGlyphs.Keyboard, stringResource(R.string.talk_type_instead), active = false, onClick = onTypeInstead)
            MokunButton(stringResource(if (state.isOver) R.string.talk_close else R.string.talk_end), onEnd, Modifier.defaultMinSize(minHeight = ROUND))
        }
        Text(stringResource(R.string.talk_synthetic), style = MokunText.chrome(TypeSize.micro, FontWeight.Medium, colors.inkMuted))
    }
}

@Composable
private fun RoundButton(glyph: Int, label: String, active: Boolean, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    Box(
        Modifier
            .size(ROUND)
            .clip(CircleShape)
            .background(if (active) colors.accentFill else colors.panelMuted)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        MokunIcon(glyph, null, size = IconSize.prominent, tint = if (active) colors.onAccent else colors.ink)
    }
}
