package app.mokun.companion.settings

import android.text.format.Formatter
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.client.connection.CompanionConnection
import app.mokun.companion.R
import app.mokun.companion.navigation.pageEnd
import app.mokun.companion.speech.VoiceHub
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.Choice
import app.mokun.design.components.GroupCard
import app.mokun.design.components.GroupChoiceRow
import app.mokun.design.components.GroupDivider
import app.mokun.design.components.GroupFooter
import app.mokun.design.components.GroupHeader
import app.mokun.design.components.GroupRow
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunDialog
import app.mokun.design.components.MokunSheet
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.speech.SpeechVoiceLabel
import java.text.NumberFormat

/**
 * The voice the phone speaks with: the voice and pace are the computer's settings (every client speaks alike), the
 * downloaded voices and the terms of the models are this phone's. Below, the dictation languages, which only the
 * phone knows.
 */
@Composable
internal fun VoicePage(connection: CompanionConnection, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val hub = remember(context) { VoiceHub.of(context) }
    val model = viewModel<VoiceViewModel>(key = "voice/${connection.host.id}") { VoiceViewModel(hub, hub.speechFor(connection)) }
    val ui by model.ui.collectAsState()
    var facts by remember { mutableStateOf<VoiceFacts?>(null) }
    LaunchedEffect(Unit) { facts = VoiceFacts.load(context) }
    VoiceContent(ui, facts, model::setVoice, model::setSpeed, model::removeAll, modifier)
}

/** The page over its state; the entry point above only wires the computer's speech plane and the phone's facts in. */
@Composable
internal fun VoiceContent(
    ui: VoiceUi,
    facts: VoiceFacts?,
    onVoice: (String?) -> Unit,
    onSpeed: (Double) -> Unit,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    var confirmingRemoval by remember { mutableStateOf(false) }
    var readingTerms by remember { mutableStateOf(false) }
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("SettingsVoicePage").padding(top = Space.s8, bottom = pageEnd())) {
        GroupCard { SpeechChoices(ui, onVoice, onSpeed) }
        if (ui.diskBytes > 0) {
            Spacer(Modifier.height(Space.s20))
            GroupCard { DownloadedRow(ui.diskBytes) { confirmingRemoval = true } }
        }
        ui.terms?.let {
            Spacer(Modifier.height(Space.s20))
            GroupCard {
                GroupRow(stringResource(R.string.voice_terms), Modifier.testTag("SettingsVoiceTerms"), AppGlyphs.FileText, opens = true, onClick = { readingTerms = true })
            }
        }
        facts?.let {
            GroupHeader(stringResource(R.string.voice_dictation))
            LanguageCard(it.dictation, unavailable = !it.dictationAvailable)
        }
        Spacer(Modifier.height(Space.s20))
        GroupCard {
            GroupRow(stringResource(R.string.voice_system), Modifier.testTag("SettingsVoiceSystem"), AppGlyphs.Gear, opens = true, onClick = { VoiceFacts.openSystemSettings(context) })
        }
        GroupFooter(stringResource(R.string.voice_footer))
    }
    if (confirmingRemoval) {
        MokunDialog(
            title = stringResource(R.string.voice_remove_title),
            message = stringResource(R.string.voice_remove_message),
            confirmLabel = stringResource(R.string.voice_remove),
            dismissLabel = stringResource(R.string.action_cancel),
            destructive = true,
            onConfirm = { confirmingRemoval = false; onRemove() },
            onDismiss = { confirmingRemoval = false },
        )
    }
    ui.terms?.takeIf { readingTerms }?.let { terms ->
        MokunSheet({ readingTerms = false }, full = true) {
            Column(Modifier.fillMaxWidth().heightIn(max = TERMS_MAX_HEIGHT).padding(horizontal = Space.s20, vertical = Space.s8).testTag("VoiceTermsSheet")) {
                Text(terms.title, Modifier.semantics { heading() }.padding(bottom = Space.s12), style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold))
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text(terms.text, style = MokunText.chrome(TypeSize.label, color = MokunTheme.colors.inkSecondary))
                }
            }
        }
    }
}

@Composable
private fun SpeechChoices(ui: VoiceUi, onVoice: (String?) -> Unit, onSpeed: (Double) -> Unit) {
    if (ui.load != VoiceLoad.Ready) {
        when (ui.load) {
            VoiceLoad.Failed -> GroupRow(stringResource(R.string.voice_not_loaded))
            VoiceLoad.Empty -> GroupRow(stringResource(R.string.voice_host_unavailable))
            else -> Unit
        }
        return
    }
    val locale = LocalConfiguration.current.locales[0]
    val multilingual = stringResource(R.string.voice_multilingual)
    val automatic = Choice("", stringResource(R.string.voice_automatic))
    val voices = ui.voices.map { Choice(it.id, "${it.name} · ${SpeechVoiceLabel.languages(it, locale, multilingual)}") }
    GroupChoiceRow(stringResource(R.string.voice_answers), listOf(automatic) + voices, ui.voiceId.orEmpty(), { onVoice(it.ifEmpty { null }) }, Modifier.testTag("SettingsVoiceChoice"), AppGlyphs.Speaker)
    GroupDivider()
    val format = NumberFormat.getNumberInstance(locale).apply { maximumFractionDigits = 2 }
    val speeds = ui.speeds.map { Choice(it, format.format(it) + "×") }
    GroupChoiceRow(stringResource(R.string.voice_speed), speeds, ui.speed, onSpeed, Modifier.testTag("SettingsVoiceSpeed"), AppGlyphs.Clock)
}

@Composable
private fun DownloadedRow(bytes: Long, onRemove: () -> Unit) {
    val size = Formatter.formatFileSize(LocalContext.current, bytes)
    GroupRow(
        stringResource(R.string.voice_downloaded), Modifier.testTag("SettingsVoiceDownloaded"), AppGlyphs.Phone, value = size,
        trailing = { MokunButton(stringResource(R.string.voice_remove), onRemove, Modifier.testTag("SettingsVoiceRemove"), look = ButtonLook.Destructive) },
    )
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

private val TERMS_MAX_HEIGHT = 560.dp
