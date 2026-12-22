package app.mokun.companion.speech

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.design.components.MokunDialog
import app.mokun.speech.PermissionOutcome
import kotlinx.coroutines.CompletableDeferred

/**
 * The microphone permission, asked at first use with the reason in the app's own words before the system
 * dialog. Once the system will not ask again, [ensure] answers `permanentlyDenied` and the screen points
 * to the system settings.
 */
@Stable
internal class MicrophonePermission(private val context: Context) {
    internal var reasonAsked by mutableStateOf<CompletableDeferred<Boolean>?>(null)
    internal var systemAsked: CompletableDeferred<Boolean>? = null
    internal var launch: () -> Unit = {}

    fun isGranted(): Boolean =
        context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    suspend fun ensure(): PermissionOutcome {
        if (isGranted()) return PermissionOutcome(granted = true)
        val agreed = CompletableDeferred<Boolean>().also { reasonAsked = it }.await()
        reasonAsked = null
        if (!agreed) return PermissionOutcome(granted = false, cancelled = true)
        val answer = CompletableDeferred<Boolean>().also { systemAsked = it }
        launch()
        val granted = answer.await()
        if (granted) return PermissionOutcome(granted = true)
        val activity = generateSequence(context) { (it as? ContextWrapper)?.baseContext }.filterIsInstance<Activity>().firstOrNull()
        val canAskAgain = activity?.shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO) == true
        return PermissionOutcome(granted = false, permanentlyDenied = !canAskAgain)
    }
}

@Composable
internal fun rememberMicrophonePermission(): MicrophonePermission {
    val context = LocalContext.current
    val permission = remember(context) { MicrophonePermission(context) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        permission.systemAsked?.complete(granted)
    }
    permission.launch = { launcher.launch(Manifest.permission.RECORD_AUDIO) }
    permission.reasonAsked?.let { asked ->
        MokunDialog(
            title = stringResource(R.string.speech_mic_reason_title),
            message = stringResource(R.string.speech_mic_reason_body),
            confirmLabel = stringResource(R.string.speech_continue),
            dismissLabel = stringResource(R.string.action_cancel),
            onConfirm = { asked.complete(true) },
            onDismiss = { asked.complete(false) },
        )
    }
    return permission
}
