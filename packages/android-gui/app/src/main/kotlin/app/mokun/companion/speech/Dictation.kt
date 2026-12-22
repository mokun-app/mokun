package app.mokun.companion.speech

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.LocaleList
import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.mokun.kit.merge.DictationMerge
import app.mokun.kit.speech.DictationState
import app.mokun.speech.DictationSession
import app.mokun.speech.OnDeviceRecognizer

/** What the composer needs of dictation: the control's state and its three actions. */
@Stable
internal class DictationUi(
    val state: DictationState,
    val toggle: () -> Unit,
    val cancel: () -> Unit,
    val download: () -> Boolean,
    val openSettings: () -> Unit,
)

/**
 * Dictation into [text]: words appear in the field as they are heard and merge with what was typed meanwhile.
 * Null where the phone has no recognizer that runs on the device; nothing is drawn then (audio never goes to a
 * server instead). [onText] receives the whole new field text.
 */
@Composable
internal fun rememberDictation(text: String, onText: (String) -> Unit): DictationUi? {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val permission = rememberMicrophonePermission()
    val engine = remember(context) { OnDeviceRecognizer(context) }
    val session = remember(engine) { DictationSession(scope, engine, { preferredLanguages() }, { permission.ensure() }) }
    if (!remember(engine) { session.isAvailable() }) return null
    val latest by rememberUpdatedState(text)
    val sink by rememberUpdatedState(onText)
    val state by session.state.collectAsState()
    val merge = remember(session) { MergeHolder() }
    LaunchedEffect(state.phase, state.transcript) {
        if (state.active && merge.value == null) merge.value = DictationMerge(latest)
        merge.value?.let { if (state.transcript.isNotEmpty()) sink(it.apply(state.transcript, latest)) }
        if (!state.active) merge.value = null
    }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner, session) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) session.interrupted() }
        owner.lifecycle.addObserver(observer)
        onDispose {
            owner.lifecycle.removeObserver(observer)
            session.release()
        }
    }
    return DictationUi(state, session::toggle, session::cancel, session::downloadMissingLanguage) { openAppSettings(context) }
}

private class MergeHolder {
    var value: DictationMerge? = null
}

internal fun preferredLanguages(): List<String> =
    LocaleList.getDefault().let { list -> (0 until list.size()).map { list[it].toLanguageTag() } }

internal fun openAppSettings(context: Context) {
    context.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )
}
