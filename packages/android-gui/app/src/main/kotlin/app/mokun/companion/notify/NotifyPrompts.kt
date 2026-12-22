package app.mokun.companion.notify

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import app.mokun.client.wire.HostKind
import app.mokun.companion.chat.asks.hostName
import kotlinx.coroutines.launch

/** Our sentence before the system's prompt, and the prompt itself; mounted once, over whatever screen is up. */
@Composable
internal fun NotifyPrompts(hub: NotifyHub, kind: HostKind) {
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    LaunchedEffect(hub) { hub.promptRequests.collect { launcher.launch(AndroidPostingSystem.PERMISSION) } }
    val asking by hub.asker.asking.collectAsState()
    if (asking) NotifyAskDialog(hostName(LocalContext.current, kind), hub.asker::allow, hub.asker::notNow)
}

/** The settings page's section over the stored choice; coming back from the system's page reads the permission again. */
@Composable
internal fun NotifySettingsHost(hub: NotifyHub, kind: HostKind) {
    val prefs by hub.asker.settings.collectAsState(NotifyPrefs())
    var visit by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { visit++ }
    val permission = remember(visit, prefs.asked) { hub.asker.status(prefs.asked) }
    val scope = rememberCoroutineScope()
    NotifySettingsSection(
        NotifySettingsUi(prefs, permission, hostName(LocalContext.current, kind)),
        onChoice = { scope.launch { hub.prefs.setChoice(it) } },
        onOngoing = { scope.launch { hub.prefs.setOngoingNotice(it) } },
        onPermission = { hub.asker.fromSettings(prefs.asked) },
    )
}
