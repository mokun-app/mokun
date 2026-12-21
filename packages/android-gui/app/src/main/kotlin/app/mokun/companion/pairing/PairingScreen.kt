package app.mokun.companion.pairing

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import app.mokun.client.pairing.PairingFailure
import app.mokun.companion.R
import app.mokun.companion.graph.SystemPermissionSource
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunTextField
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** The pairing flow: scan or type the link, check the address and fingerprint, pair. */
@Composable
fun PairingScreen(vm: PairingViewModel, scanFirst: Boolean, onClose: () -> Unit, onDone: () -> Unit, modifier: Modifier = Modifier) {
    val step by vm.step.collectAsState()
    LaunchedEffect(step) { if (step == PairingStep.Done) onDone() }
    Column(modifier.fillMaxSize().padding(Space.s24), verticalArrangement = Arrangement.spacedBy(Space.s16)) {
        when (val current = step) {
            is PairingStep.Entry -> EntryStep(current, scanFirst, vm::submit, onClose)
            is PairingStep.Confirm -> ConfirmStep(current, vm::confirm, vm::back)
            is PairingStep.LocalNetwork -> LocalNetworkStep(current.denied, vm::permissionAnswered, vm::back)
            PairingStep.Working -> Working()
            is PairingStep.Failed -> FailedStep(current.failure, vm::back, onClose)
            PairingStep.KeystoreRefused -> Message(stringResource(R.string.pair_keystore_refused), stringResource(R.string.action_retry), vm::back)
            PairingStep.Done -> Unit
        }
    }
}

@Composable
private fun Title(text: String) = Text(text, style = MokunText.prose(TypeSize.panelTitle, FontWeight.SemiBold, MokunTheme.colors.ink))

@Composable
private fun Body(text: String, modifier: Modifier = Modifier) =
    Text(text, modifier, style = MokunText.chrome(TypeSize.body, color = MokunTheme.colors.inkSecondary))

@Composable
private fun ColumnScope.EntryStep(step: PairingStep.Entry, scanFirst: Boolean, onText: (String) -> Unit, onClose: () -> Unit) {
    var typing by remember { mutableStateOf(!scanFirst) }
    var text by remember { mutableStateOf("") }
    Title(stringResource(R.string.pair_title))
    step.problem?.let { Text(stringResource(if (it == LinkProblem.Expired) R.string.pair_link_expired else R.string.pair_link_unreadable), style = MokunText.chrome(TypeSize.label, color = MokunTheme.colors.danger)) }
    if (typing) {
        Body(stringResource(R.string.pair_type_hint))
        MokunTextField(text, { text = it }, stringResource(R.string.pair_link_placeholder), Modifier.fillMaxWidth(), singleLine = false)
        MokunButton(stringResource(R.string.pair_continue), { onText(text) }, enabled = text.isNotBlank())
        MokunButton(stringResource(R.string.pair_scan_instead), { typing = false }, look = ButtonLook.Quiet)
    } else {
        Body(stringResource(R.string.pair_scan_hint))
        QrScanner(onText, onTypeInstead = { typing = true }, modifier = Modifier.weight(1f))
        MokunButton(stringResource(R.string.pair_type_instead), { typing = true }, look = ButtonLook.Quiet)
    }
    MokunButton(stringResource(R.string.action_cancel), onClose, look = ButtonLook.Quiet)
}

@Composable
private fun ConfirmStep(step: PairingStep.Confirm, onConfirm: () -> Unit, onBack: () -> Unit) {
    val colors = MokunTheme.colors
    Title(stringResource(R.string.pair_confirm_title))
    Body(stringResource(R.string.pair_confirm_body))
    Text(step.facts.address, style = MokunText.mono(TypeSize.body, colors.ink))
    Text(step.facts.fingerprint, style = MokunText.mono(TypeSize.body, colors.inkSecondary))
    MokunButton(stringResource(R.string.pair_confirm_action), onConfirm)
    MokunButton(stringResource(R.string.action_cancel), onBack, look = ButtonLook.Quiet)
}

@Composable
private fun Working() {
    Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        CircularProgressIndicator(color = MokunTheme.colors.accent)
        Body(stringResource(R.string.pair_working), Modifier.padding(top = Space.s16))
    }
}

@Composable
internal fun FailedStep(failure: PairingFailure, onRetry: () -> Unit, onClose: () -> Unit) {
    val copy = PairingCopy.of(failure)
    val context = LocalContext.current
    Title(stringResource(copy.titleRes))
    Body(stringResource(copy.nextRes))
    if (copy.offersSettings) MokunButton(stringResource(R.string.action_open_settings), { openAppSettings(context) })
    MokunButton(stringResource(R.string.action_retry), onRetry, look = if (copy.offersSettings) ButtonLook.Bordered else ButtonLook.Prominent)
    MokunButton(stringResource(R.string.action_cancel), onClose, look = ButtonLook.Quiet)
}

/** The local network permission as its own state: the sentence, the system prompt, or the way to system settings. */
@Composable
private fun LocalNetworkStep(denied: Boolean, onAnswered: () -> Unit, onBack: () -> Unit) {
    val context = LocalContext.current
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { onAnswered() }
    Title(stringResource(R.string.localnet_title))
    Body(stringResource(if (denied) R.string.localnet_denied else R.string.localnet_why))
    if (denied) {
        MokunButton(stringResource(R.string.action_open_settings), { openAppSettings(context) })
        MokunButton(stringResource(R.string.localnet_check_again), onAnswered, look = ButtonLook.Bordered)
    } else {
        MokunButton(stringResource(R.string.localnet_allow), { launcher.launch(SystemPermissionSource.PERMISSION) })
    }
    MokunButton(stringResource(R.string.action_cancel), onBack, look = ButtonLook.Quiet)
}

@Composable
private fun Message(text: String, action: String, onAction: () -> Unit) {
    Body(text, Modifier.fillMaxWidth())
    MokunButton(action, onAction)
}

/** Opens this app's page in the system settings, where a refused permission is switched on. */
fun openAppSettings(context: android.content.Context) {
    context.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )
}
