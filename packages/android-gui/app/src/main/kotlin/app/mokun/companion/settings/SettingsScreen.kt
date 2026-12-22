package app.mokun.companion.settings

import app.mokun.companion.notify.NotifySettingsHost
import app.mokun.companion.notify.LocalNotifyHub
import android.content.Context
import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.companion.R
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.components.MokunRow
import app.mokun.design.components.SectionHeader
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** Entry point of this page, opened over the main screen; the shell draws the bar above it and [onBack] closes it. */
@Composable
fun SettingsScreen(host: HostHandle, shell: ShellActions, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val model = viewModel<SettingsViewModel>(key = "settings/${host.host.id}") {
        SettingsViewModel(StoredAppPreferences.of(context), host.host.name, host.connection.state, AppFacts.read(context))
    }
    val ui by model.ui.collectAsState()
    SettingsContent(ui, model::setAppearance, model::setChatTextSize, model::setHaptics, shell::openComputers, { Notices.read(context) }, modifier) {
        LocalNotifyHub.current?.let { NotifySettingsHost(it, host.host.kind) }
    }
}

/** The page over its state; the entry point above only wires the app's stores and the computer in. */
@Composable
internal fun SettingsContent(
    ui: SettingsUi,
    onAppearance: (Appearance) -> Unit,
    onTextSize: (Int) -> Unit,
    onHaptics: (Boolean) -> Unit,
    onComputers: () -> Unit,
    notices: () -> String?,
    modifier: Modifier = Modifier,
    notifications: @Composable () -> Unit = {},
) {
    var showNotices by remember { mutableStateOf(false) }
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("SettingsScreen").padding(bottom = Space.s24)) {
        SectionHeader(stringResource(R.string.settings_computer))
        ComputerRow(ui, onComputers)
        SectionHeader(stringResource(R.string.settings_general))
        AppearanceChoice(ui.prefs.appearance, onAppearance)
        TextSizeRow(ui.prefs.chatTextSize, onTextSize)
        SwitchRow(stringResource(R.string.settings_haptics), ui.prefs.haptics, onHaptics)
        notifications()
        SectionHeader(stringResource(R.string.settings_about))
        ValueRow(stringResource(R.string.settings_version), ui.versionLine)
        if (ui.hasNotices) {
            MokunRow(onClick = { showNotices = true }, Modifier.testTag("SettingsLicenses")) {
                Text(stringResource(R.string.settings_licenses), Modifier.weight(1f), style = MokunText.chrome(TypeSize.body))
                MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.toolbar, tint = MokunTheme.colors.inkMuted)
            }
        }
    }
    if (showNotices) NoticesSheet(notices(), onDismiss = { showNotices = false })
}

@Composable
private fun ComputerRow(ui: SettingsUi, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    val status = stringResource(
        when (ui.link) {
            LinkStatus.Connected -> R.string.settings_link_connected
            LinkStatus.Connecting -> R.string.settings_link_connecting
            LinkStatus.NotConnected -> R.string.settings_link_not_connected
        },
    )
    MokunRow(onClick, Modifier.testTag("SettingsComputer")) {
        MokunIcon(AppGlyphs.Desktop, null, size = IconSize.large, tint = colors.inkSecondary)
        Column(Modifier.weight(1f)) {
            Text(ui.computerName, style = MokunText.chrome(TypeSize.body), maxLines = 2)
            Text(status, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
        }
        MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.toolbar, tint = colors.inkMuted)
    }
}

@Composable
private fun AppearanceChoice(current: Appearance, onPick: (Appearance) -> Unit) {
    val colors = MokunTheme.colors
    Text(stringResource(R.string.settings_appearance), Modifier.padding(horizontal = Space.s24, vertical = Space.s8), style = MokunText.chrome(TypeSize.body))
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s16), horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
        Appearance.entries.forEach { option ->
            val on = option == current
            val label = stringResource(
                when (option) {
                    Appearance.System -> R.string.settings_appearance_system
                    Appearance.Light -> R.string.settings_appearance_light
                    Appearance.Dark -> R.string.settings_appearance_dark
                },
            )
            Row(
                Modifier.weight(1f).padding(vertical = Space.s2)
                    .selectable(on, role = Role.RadioButton) { onPick(option) }
                    .padding(horizontal = Space.s8),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Space.s6),
            ) {
                RadioButton(on, null)
                Text(label, style = MokunText.chrome(TypeSize.label, color = if (on) colors.ink else colors.inkSecondary), maxLines = 2)
            }
        }
    }
}

@Composable
private fun TextSizeRow(size: Int, onChange: (Int) -> Unit) {
    val colors = MokunTheme.colors
    val label = stringResource(R.string.settings_text_size)
    val value = stringResource(R.string.settings_text_size_value, size)
    Column(Modifier.fillMaxWidth().padding(horizontal = Space.s24, vertical = Space.s8), verticalArrangement = Arrangement.spacedBy(Space.s4)) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.s12)) {
            Text(label, Modifier.weight(1f), style = MokunText.chrome(TypeSize.body))
            Text(value, style = MokunText.chrome(TypeSize.body, color = colors.inkSecondary))
        }
        Slider(
            value = size.toFloat(),
            onValueChange = { onChange(it.toInt()) },
            valueRange = ChatTextSize.MIN.toFloat()..ChatTextSize.MAX.toFloat(),
            steps = ChatTextSize.MAX - ChatTextSize.MIN - 1,
            modifier = Modifier.semantics { contentDescription = label; stateDescription = value }.testTag("SettingsTextSize"),
            colors = SliderDefaults.colors(thumbColor = colors.accent, activeTrackColor = colors.accent, inactiveTrackColor = colors.borderSoft),
        )
        Text(stringResource(R.string.settings_text_size_sample), style = MokunText.prose(size.sp))
    }
}

@Composable
private fun SwitchRow(label: String, on: Boolean, onChange: (Boolean) -> Unit) {
    val colors = MokunTheme.colors
    Row(
        Modifier.fillMaxWidth().padding(horizontal = Space.s24).toggleable(on, role = Role.Switch, onValueChange = onChange),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
    ) {
        Text(label, Modifier.weight(1f).padding(vertical = Space.s12), style = MokunText.chrome(TypeSize.body))
        Switch(on, null, colors = SwitchDefaults.colors(checkedTrackColor = colors.accent))
    }
}

@Composable
private fun ValueRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s24, vertical = Space.s12), horizontalArrangement = Arrangement.spacedBy(Space.s12)) {
        Text(label, Modifier.weight(1f), style = MokunText.chrome(TypeSize.body))
        Text(value, style = MokunText.chrome(TypeSize.body, color = MokunTheme.colors.inkSecondary))
    }
}

/** The version of this build as the package manager knows it. */
internal fun AppFacts.Companion.read(context: Context): AppFacts {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    val build = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
    return AppFacts(info.versionName.orEmpty(), build, Notices.exists(context))
}
