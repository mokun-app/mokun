package app.mokun.companion.settings

import android.content.Context
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.companion.R
import app.mokun.companion.hosts.HostNames
import app.mokun.companion.navigation.PageFrame
import app.mokun.companion.navigation.PageHead
import app.mokun.companion.navigation.pageEnd
import app.mokun.companion.notify.LocalNotifyHub
import app.mokun.companion.notify.NotifySettingsHost
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.components.Choice
import app.mokun.design.components.GroupCard
import app.mokun.design.components.GroupChoiceRow
import app.mokun.design.components.GroupDivider
import app.mokun.design.components.GroupHeader
import app.mokun.design.components.GroupRow
import app.mokun.design.components.GroupRowHeight
import app.mokun.design.components.GroupSwitchRow
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** The pages inside Settings; the root is the list. */
private enum class SettingsPage { Root, TextSize, Voice }

/**
 * Entry point of Settings. It draws its own frame because its pages inside (text size, voice) change the bar:
 * [onBack] leaves Settings from the list and goes back one page from a nested one.
 */
@Composable
fun SettingsScreen(host: HostHandle, shell: ShellActions, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val name = HostNames.label(context, host.host)
    val model = viewModel<SettingsViewModel>(key = "settings/${host.host.id}") {
        SettingsViewModel(StoredAppPreferences.of(context), name, host.connection.state, AppFacts.read(context))
    }
    val ui by model.ui.collectAsState()
    var page by rememberSaveable { mutableStateOf(SettingsPage.Root) }
    BackHandler(page != SettingsPage.Root) { page = SettingsPage.Root }
    val toList = { page = SettingsPage.Root }
    when (page) {
        SettingsPage.Root -> PageFrame(stringResource(R.string.drawer_settings), onBack, modifier, head = PageHead.Inline) {
            SettingsContent(
                ui, model::setAppearance, model::setHaptics, shell::openComputers,
                onTextSize = { page = SettingsPage.TextSize }, onVoice = { page = SettingsPage.Voice },
                notices = { Notices.read(context) },
            ) { LocalNotifyHub.current?.let { NotifySettingsHost(it, host.host.kind) } }
        }
        SettingsPage.TextSize -> PageFrame(stringResource(R.string.settings_text_size), toList, modifier, head = PageHead.Nested) {
            TextSizePage(ui.prefs.chatTextSize, model::setChatTextSize)
        }
        SettingsPage.Voice -> PageFrame(stringResource(R.string.settings_voice), toList, modifier, head = PageHead.Nested) { VoicePage() }
    }
}

/** The list over its state; the entry point above only wires the app's stores and the computer in. */
@Composable
internal fun SettingsContent(
    ui: SettingsUi,
    onAppearance: (Appearance) -> Unit,
    onHaptics: (Boolean) -> Unit,
    onComputers: () -> Unit,
    onTextSize: () -> Unit,
    onVoice: () -> Unit,
    notices: () -> String?,
    modifier: Modifier = Modifier,
    notifications: @Composable () -> Unit = {},
) {
    var showNotices by remember { mutableStateOf(false) }
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("SettingsScreen").padding(top = Space.s8, bottom = pageEnd())) {
        GroupCard { ComputerSummary(ui, onComputers) }
        Spacer(Modifier.height(Space.s20))
        notifications()
        GroupHeader(stringResource(R.string.settings_general))
        GroupCard {
            val appearance = Appearance.entries.map { Choice(it, stringResource(appearanceLabel(it))) }
            GroupChoiceRow(stringResource(R.string.settings_appearance), appearance, ui.prefs.appearance, onAppearance, Modifier.testTag("SettingsAppearance"), AppGlyphs.Contrast)
            GroupDivider()
            GroupRow(
                stringResource(R.string.settings_text_size), Modifier.testTag("SettingsTextSizeRow"), AppGlyphs.TextSize,
                value = stringResource(R.string.settings_text_size_value, ui.prefs.chatTextSize), opens = true, onClick = onTextSize,
            )
            GroupDivider()
            GroupSwitchRow(stringResource(R.string.settings_haptics), ui.prefs.haptics, onHaptics, Modifier.testTag("SettingsHaptics"), AppGlyphs.Phone)
            GroupDivider()
            GroupRow(stringResource(R.string.settings_voice), Modifier.testTag("SettingsVoiceRow"), AppGlyphs.Speaker, opens = true, onClick = onVoice)
        }
        GroupHeader(stringResource(R.string.settings_about))
        GroupCard {
            GroupRow(stringResource(R.string.settings_version), glyph = AppGlyphs.Info, value = ui.versionLine)
            if (ui.hasNotices) {
                GroupDivider()
                GroupRow(stringResource(R.string.settings_licenses), Modifier.testTag("SettingsLicenses"), AppGlyphs.FileText, opens = true, onClick = { showNotices = true })
            }
        }
    }
    if (showNotices) NoticesSheet(notices(), onDismiss = { showNotices = false })
}

private fun appearanceLabel(option: Appearance): Int = when (option) {
    Appearance.System -> R.string.settings_appearance_system
    Appearance.Light -> R.string.settings_appearance_light
    Appearance.Dark -> R.string.settings_appearance_dark
}

/** Which computer, and whether the phone reaches it. */
@Composable
private fun ComputerSummary(ui: SettingsUi, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    Row(
        Modifier.fillMaxWidth().defaultMinSize(minHeight = GroupRowHeight).clickable(role = Role.Button, onClick = onClick)
            .testTag("SettingsComputer").padding(horizontal = Space.s20, vertical = Space.s10),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
    ) {
        Box(Modifier.size(IconSize.display), Alignment.Center) { MokunIcon(AppGlyphs.Desktop, null, size = IconSize.empty, tint = colors.inkSecondary) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(ui.computerName, style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold), maxLines = 1, overflow = TextOverflow.Ellipsis)
            ConnectionStatusLine(ui.link)
        }
        MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.toolbar, tint = colors.inkMuted)
    }
}

/** The version of this build as the package manager knows it. */
internal fun AppFacts.Companion.read(context: Context): AppFacts {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    val build = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
    return AppFacts(info.versionName.orEmpty(), build, Notices.exists(context))
}
