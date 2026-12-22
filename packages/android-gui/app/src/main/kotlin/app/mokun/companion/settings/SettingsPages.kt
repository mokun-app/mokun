package app.mokun.companion.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.sp
import app.mokun.companion.R
import app.mokun.companion.navigation.pageEnd
import app.mokun.design.components.GroupCard
import app.mokun.design.components.GroupDivider
import app.mokun.design.components.GroupFooter
import app.mokun.design.components.GroupHeader
import app.mokun.design.components.GroupRow
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space

/** The chat's reading size, with a sample paragraph in the chat's own type. */
@Composable
internal fun TextSizePage(size: Int, onChange: (Int) -> Unit, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    val label = stringResource(R.string.settings_text_size)
    val value = stringResource(R.string.settings_text_size_value, size)
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("SettingsTextSizePage").padding(top = Space.s8, bottom = pageEnd())) {
        GroupCard {
            Text(
                stringResource(R.string.settings_text_size_sample),
                Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s16),
                style = MokunText.prose(size.sp),
            )
        }
        Row(
            Modifier.padding(top = Space.s20).fillMaxWidth().padding(horizontal = Space.s20 + Space.s20),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s12),
        ) {
            MokunIcon(AppGlyphs.TextSize, null, size = IconSize.toolbar, tint = colors.inkMuted)
            Slider(
                value = size.toFloat(),
                onValueChange = { onChange(it.toInt()) },
                valueRange = ChatTextSize.MIN.toFloat()..ChatTextSize.MAX.toFloat(),
                steps = ChatTextSize.MAX - ChatTextSize.MIN - 1,
                modifier = Modifier.weight(1f).semantics { contentDescription = label; stateDescription = value }.testTag("SettingsTextSize"),
                colors = SliderDefaults.colors(thumbColor = colors.accent, activeTrackColor = colors.accent, inactiveTrackColor = colors.borderSoft),
            )
            MokunIcon(AppGlyphs.TextSize, null, size = IconSize.prominent, tint = colors.inkMuted)
        }
        GroupFooter(value)
    }
}

/** What this phone can recognize and speak without a network, and the way to the system's voice settings. */
@Composable
internal fun VoicePage(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    var facts by remember { mutableStateOf<VoiceFacts?>(null) }
    LaunchedEffect(Unit) { facts = VoiceFacts.load(context) }
    val loaded = facts
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("SettingsVoicePage").padding(top = Space.s8, bottom = pageEnd())) {
        if (loaded != null) {
            GroupHeader(stringResource(R.string.voice_dictation))
            LanguageCard(loaded.dictation, unavailable = !loaded.dictationAvailable)
            GroupHeader(stringResource(R.string.voice_read_aloud))
            LanguageCard(loaded.reading, unavailable = false)
        }
        Spacer(Modifier.height(Space.s20))
        GroupCard {
            GroupRow(stringResource(R.string.voice_system), Modifier.testTag("SettingsVoiceSystem"), AppGlyphs.Gear, opens = true, onClick = { VoiceFacts.openSystemSettings(context) })
        }
        GroupFooter(stringResource(R.string.voice_footer))
    }
}

@Composable
private fun LanguageCard(languages: List<String>?, unavailable: Boolean) {
    GroupCard {
        when {
            unavailable -> GroupRow(stringResource(R.string.voice_unavailable))
            languages == null -> GroupRow(stringResource(R.string.voice_unreadable))
            languages.isEmpty() -> GroupRow(stringResource(R.string.voice_none))
            else -> languages.forEachIndexed { index, name ->
                if (index > 0) GroupDivider(Space.s20)
                GroupRow(name)
            }
        }
    }
}
