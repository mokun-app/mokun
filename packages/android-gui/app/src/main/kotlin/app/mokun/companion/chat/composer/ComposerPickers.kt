package app.mokun.companion.chat.composer

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import java.util.UUID
import kotlinx.coroutines.launch

/** The three ways a file reaches the composer; the camera is null on a phone that cannot take a picture. */
internal class AttachLaunchers(val photo: () -> Unit, val camera: (() -> Unit)?, val file: () -> Unit)

/**
 * The system pickers. A camera shot is written to a pending row of the shared pictures and removed once it
 * is read, so nothing is left in the gallery and no file provider is needed.
 */
@Composable
internal fun rememberAttachLaunchers(model: ComposerModel): AttachLaunchers {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val resolver = context.contentResolver
    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(AttachmentLimits.MAX_PER_MESSAGE)) { uris ->
        if (uris.isNotEmpty()) model.photos(uris.map { PickedUri(resolver, it) })
    }
    val files = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) model.documents(uris.map { PickedUri(resolver, it) })
    }
    var shot: Uri? = remember { null }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { taken ->
        val target = shot
        shot = null
        if (target == null) return@rememberLauncherForActivityResult
        if (!taken) {
            discard(context, target)
            return@rememberLauncherForActivityResult
        }
        scope.launch {
            model.photos(listOf(PickedUri(resolver, target))).join()
            discard(context, target)
        }
    }
    val launchCamera = {
        val uri = pendingPicture(context)
        if (uri != null) {
            shot = uri
            camera.launch(uri)
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> if (granted) launchCamera() }
    val canShoot = remember { context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY) }
    return remember(model, canShoot) {
        AttachLaunchers(
            photo = { photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
            camera = if (canShoot) {
                {
                    if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) launchCamera()
                    else permission.launch(Manifest.permission.CAMERA)
                }
            } else {
                null
            },
            file = { files.launch(arrayOf("*/*")) },
        )
    }
}

private fun pendingPicture(context: Context): Uri? = runCatching {
    val values = ContentValues().apply {
        put(MediaStore.Images.Media.DISPLAY_NAME, "mokun-${UUID.randomUUID()}.jpg")
        put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
        put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Mokun")
    }
    context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
}.getOrNull()

private fun discard(context: Context, uri: Uri) {
    runCatching { context.contentResolver.delete(uri, null, null) }
}
