package app.mokun.companion.notify

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import app.mokun.companion.R
import app.mokun.design.components.MokunDialog
import app.mokun.design.components.MokunRow
import app.mokun.design.components.SectionHeader
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.notify.NotificationPermission

/** What the notification section shows; the asker and the preferences compute it, the page only draws it. */
data class NotifySettingsUi(
    val prefs: NotifyPrefs,
    val permission: NotificationPermission.Status,
    /** The computer's name for the sentence under the section: "Mac" or "PC". */
    val hostName: String,
)

/** The settings page's notification section (AND-4, NOT-1): who decides what is posted, and the way to the system's permission. */
@Composable
fun NotifySettingsSection(
    ui: NotifySettingsUi,
    onChoice: (NotifyChoice) -> Unit,
    onOngoing: (Boolean) -> Unit,
    onPermission: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MokunTheme.colors
    Column(modifier.testTag("NotifySettings")) {
        SectionHeader(stringResource(R.string.notify_settings_title))
        if (ui.permission != NotificationPermission.Status.Granted) {
            MokunRow(onPermission, Modifier.testTag("NotifyPermission")) {
                Text(
                    stringResource(if (ui.permission == NotificationPermission.Status.CanAsk) R.string.notify_allow_title else R.string.notify_open_system),
                    Modifier.weight(1f),
                    style = MokunText.chrome(TypeSize.body, color = colors.accent),
                )
            }
        }
        NotifyChoice.entries.forEach { option ->
            val on = option == ui.prefs.choice
            val label = when (option) {
                NotifyChoice.Computer -> stringResource(R.string.notify_choice_computer, ui.hostName)
                NotifyChoice.All -> stringResource(R.string.notify_choice_all)
                NotifyChoice.Important -> stringResource(R.string.notify_choice_important)
                NotifyChoice.Off -> stringResource(R.string.notify_choice_off)
            }
            Row(
                Modifier.fillMaxWidth().selectable(on, role = Role.RadioButton) { onChoice(option) }
                    .padding(horizontal = Space.s24, vertical = Space.s12).testTag("NotifyChoice-${option.wire}"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Space.s12),
            ) {
                RadioButton(on, null)
                Text(label, style = MokunText.chrome(TypeSize.body), maxLines = 2)
            }
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = Space.s24).toggleable(ui.prefs.ongoingNotice, role = Role.Switch, onValueChange = onOngoing)
                .testTag("NotifyOngoing"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s12),
        ) {
            Text(stringResource(R.string.notify_ongoing), Modifier.weight(1f).padding(vertical = Space.s12), style = MokunText.chrome(TypeSize.body))
            Switch(ui.prefs.ongoingNotice, null, colors = SwitchDefaults.colors(checkedTrackColor = colors.accent))
        }
        Text(
            stringResource(R.string.notify_connected_only, ui.hostName),
            Modifier.padding(horizontal = Space.s24, vertical = Space.s8),
            style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary),
        )
    }
}

/** Our one sentence before the system's prompt; shown once, at the first message. */
@Composable
fun NotifyAskDialog(hostName: String, onAllow: () -> Unit, onNotNow: () -> Unit) {
    MokunDialog(
        title = stringResource(R.string.notify_allow_title),
        message = stringResource(R.string.notify_allow_reason, hostName),
        confirmLabel = stringResource(R.string.notify_allow),
        dismissLabel = stringResource(R.string.notify_not_now),
        onConfirm = onAllow,
        onDismiss = onNotNow,
    )
}
