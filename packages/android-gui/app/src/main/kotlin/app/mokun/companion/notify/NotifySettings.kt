package app.mokun.companion.notify

import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.design.components.Choice
import app.mokun.design.components.GroupCard
import app.mokun.design.components.GroupChoiceRow
import app.mokun.design.components.GroupDivider
import app.mokun.design.components.GroupFooter
import app.mokun.design.components.GroupRow
import app.mokun.design.components.GroupSwitchRow
import app.mokun.design.components.MokunDialog
import app.mokun.design.icons.AppGlyphs
import app.mokun.kit.notify.NotificationPermission

/** What the notification section shows; the asker and the preferences compute it, the page only draws it. */
data class NotifySettingsUi(
    val prefs: NotifyPrefs,
    val permission: NotificationPermission.Status,
    /** The computer's name for the sentence under the section: "Mac" or "PC". */
    val hostName: String,
)

/** The settings page's notification card (AND-4, NOT-1): who decides what is posted, the way to the system's permission, the running notice. */
@Composable
fun NotifySettingsSection(
    ui: NotifySettingsUi,
    onChoice: (NotifyChoice) -> Unit,
    onOngoing: (Boolean) -> Unit,
    onPermission: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val choices = NotifyChoice.entries.map { option ->
        Choice(
            option,
            when (option) {
                NotifyChoice.Computer -> stringResource(R.string.notify_choice_computer, ui.hostName)
                NotifyChoice.All -> stringResource(R.string.notify_choice_all)
                NotifyChoice.Important -> stringResource(R.string.notify_choice_important)
                NotifyChoice.Off -> stringResource(R.string.notify_choice_off)
            },
        )
    }
    Column(modifier.testTag("NotifySettings")) {
        GroupCard {
            GroupChoiceRow(stringResource(R.string.notify_settings_title), choices, ui.prefs.choice, onChoice, Modifier.testTag("NotifyChoice"), AppGlyphs.Bell)
            if (ui.permission != NotificationPermission.Status.Granted) {
                val canAsk = ui.permission == NotificationPermission.Status.CanAsk
                GroupDivider()
                GroupRow(
                    stringResource(if (canAsk) R.string.notify_allow_title else R.string.notify_open_system),
                    Modifier.testTag("NotifyPermission"), if (canAsk) AppGlyphs.Bell else AppGlyphs.Alert, onClick = onPermission,
                )
            }
            GroupDivider()
            GroupSwitchRow(stringResource(R.string.notify_ongoing), ui.prefs.ongoingNotice, onOngoing, Modifier.testTag("NotifyOngoing"), AppGlyphs.BellRinging)
        }
        GroupFooter(stringResource(R.string.notify_connected_only, ui.hostName))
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
