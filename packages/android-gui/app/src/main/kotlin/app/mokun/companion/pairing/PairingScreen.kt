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
import androidx.compose.foundation.layout.navigationBarsPadding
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
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.HostKind
import app.mokun.companion.hosts.HostNames
import app.mokun.companion.navigation.PageFrame
import app.mokun.companion.navigation.pageEnd
import app.mokun.design.components.ChromePill
import app.mokun.design.components.GroupCard
import app.mokun.design.components.GroupDivider
import app.mokun.design.components.GroupHeader
import app.mokun.design.components.GroupRow
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.tokens.Radius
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

/**
 * The Add computer page, with its own frame: the Pair button stands at the end of its bar, as on the iPhone,
 * and Cancel at the start. [scanFirst] opens the camera at once.
 */
@Composable
fun PairingScreen(vm: PairingViewModel, scanFirst: Boolean, onClose: () -> Unit, onDone: () -> Unit, modifier: Modifier = Modifier) {
    val step by vm.step.collectAsState()
    val form by vm.form.collectAsState()
    val context = LocalContext.current
    val defaultName = remember { HostNames.defaultName(context, HostKind.Mac) }
    var scanning by rememberSaveable { mutableStateOf(scanFirst && form.link.isEmpty()) }
    LaunchedEffect(step) {
        if (step != PairingStep.Done) return@LaunchedEffect
        onDone()
        vm.reset()
    }
    BackHandler(step != PairingStep.Entry || scanning) { if (step != PairingStep.Entry) vm.back() else scanning = false }
    PageFrame(
        stringResource(R.string.hosts_add), onClose, modifier, leave = stringResource(R.string.action_cancel),
        actions = {
            if (step == PairingStep.Entry && !scanning) {
                ChromePill(stringResource(R.string.pair_confirm_action), { vm.confirm(defaultName) }, Modifier.testTag("PairConfirm"), strong = true, enabled = form.link.isNotEmpty())
            }
        },
    ) {
        when (val current = step) {
            PairingStep.Entry -> if (scanning) ScanStep({ vm.setLink(it); scanning = false; vm.confirm(defaultName) }, { scanning = false }) else FormStep(form, defaultName, vm::setName, vm::setLink, vm::useDifferentLink, onScan = { scanning = true })
            is PairingStep.LocalNetwork -> Steps { LocalNetworkStep(current.denied, vm::permissionAnswered) }
            PairingStep.Working -> Working()
            is PairingStep.Failed -> Steps { FailedStep(current.failure, vm::back) }
            PairingStep.KeystoreRefused -> Steps { Message(stringResource(R.string.pair_keystore_refused), stringResource(R.string.action_retry), vm::back) }
            PairingStep.Done -> Unit
        }
    }
}

@Composable
private fun Steps(content: @Composable ColumnScope.() -> Unit) =
    Column(Modifier.fillMaxSize().navigationBarsPadding().padding(Space.s24), verticalArrangement = Arrangement.spacedBy(Space.s16), content = content)

@Composable
private fun Title(text: String) = Text(text, style = MokunText.prose(TypeSize.panelTitle, FontWeight.SemiBold, MokunTheme.colors.ink))

@Composable
private fun Body(text: String, modifier: Modifier = Modifier) =
    Text(text, modifier, style = MokunText.chrome(TypeSize.body, color = MokunTheme.colors.inkSecondary))

@Composable
private fun ScanStep(onText: (String) -> Unit, onTypeInstead: () -> Unit) {
    Column(Modifier.fillMaxSize().navigationBarsPadding().padding(horizontal = Space.s24).padding(bottom = Space.s16), verticalArrangement = Arrangement.spacedBy(Space.s16)) {
        Body(stringResource(R.string.pair_scan_hint))
        QrScanner(onText, onTypeInstead, Modifier.weight(1f))
        MokunButton(stringResource(R.string.pair_type_instead), onTypeInstead, look = ButtonLook.Quiet)
    }
}

/** The iPhone's form: a way to scan, the computer's name, the link with what it says, and the one explaining sentence. */
@Composable
internal fun FormStep(
    form: PairingForm,
    defaultName: String,
    onName: (String) -> Unit,
    onLink: (String) -> Unit,
    onDifferentLink: () -> Unit,
    onScan: () -> Unit,
) {
    val colors = MokunTheme.colors
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("PairForm").padding(top = Space.s8, bottom = pageEnd())) {
        GroupCard { GroupRow(stringResource(R.string.pair_scan_qr), Modifier.testTag("PairScan"), AppGlyphs.Camera, onClick = onScan) }
        GroupHeader(stringResource(R.string.settings_computer))
        MokunTextField(
            form.name ?: defaultName, onName, stringResource(R.string.hosts_rename_hint),
            Modifier.padding(horizontal = Space.s20).fillMaxWidth().testTag("PairName"), radius = Radius.group,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        )
        GroupHeader(stringResource(R.string.pair_link_header))
        val facts = form.facts
        if (facts != null) {
            GroupCard {
                GroupRow(stringResource(R.string.pair_link_ok), glyph = AppGlyphs.DoneCircle)
                GroupDivider()
                FactRow(stringResource(R.string.pair_address), facts.address, mono = false)
                GroupDivider(Space.s20)
                FactRow(stringResource(R.string.pair_fingerprint), facts.fingerprint, mono = true)
                GroupDivider(Space.s20)
                GroupRow(stringResource(R.string.pair_different_link), Modifier.testTag("PairDifferentLink"), onClick = onDifferentLink)
            }
        } else {
            MokunTextField(
                form.link, onLink, stringResource(R.string.pair_link_placeholder),
                Modifier.padding(horizontal = Space.s20).fillMaxWidth().testTag("PairLink"), radius = Radius.group,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done, autoCorrectEnabled = false),
            )
        }
        form.problem?.let {
            Text(
                stringResource(if (it == LinkProblem.Expired) R.string.pair_link_expired else R.string.pair_link_unreadable),
                Modifier.padding(horizontal = Space.s40, vertical = Space.s8).testTag("PairProblem"),
                style = MokunText.chrome(TypeSize.caption, color = colors.danger),
            )
        }
        Spacer(Modifier.height(Space.s24))
        GroupCard {
            Text(
                stringResource(R.string.pair_footer), Modifier.padding(horizontal = Space.s20, vertical = Space.s16),
                style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted),
            )
        }
    }
}

@Composable
private fun FactRow(title: String, value: String, mono: Boolean) {
    val colors = MokunTheme.colors
    GroupRow(title) {
        Text(
            value, Modifier.widthIn(max = FACT_MAX_WIDTH), textAlign = TextAlign.End,
            style = if (mono) MokunText.mono(TypeSize.caption, colors.inkMuted) else MokunText.chrome(TypeSize.body, color = colors.inkMuted),
        )
    }
}

private val FACT_MAX_WIDTH = 200.dp

@Composable
private fun Working() {
    Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        CircularProgressIndicator(color = MokunTheme.colors.accent)
        Body(stringResource(R.string.pair_working), Modifier.padding(top = Space.s16))
    }
}

@Composable
internal fun ColumnScope.FailedStep(failure: PairingFailure, onRetry: () -> Unit) {
    val copy = PairingCopy.of(failure)
    val context = LocalContext.current
    Title(stringResource(copy.titleRes))
    Body(stringResource(copy.nextRes))
    if (copy.offersSettings) MokunButton(stringResource(R.string.action_open_settings), { openAppSettings(context) })
    MokunButton(stringResource(R.string.action_retry), onRetry, look = if (copy.offersSettings) ButtonLook.Bordered else ButtonLook.Prominent)
}

/** The local network permission as its own state: the sentence, the system prompt, or the way to system settings. */
@Composable
private fun ColumnScope.LocalNetworkStep(denied: Boolean, onAnswered: () -> Unit) {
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
}

@Composable
private fun ColumnScope.Message(text: String, action: String, onAction: () -> Unit) {
    Body(text, Modifier.fillMaxWidth())
    MokunButton(action, onAction)
}

/** Opens this app's page in the system settings, where a refused permission is switched on. */
fun openAppSettings(context: android.content.Context) {
    context.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )
}
