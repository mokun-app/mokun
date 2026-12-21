package app.mokun.companion.pairing

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import java.util.concurrent.Executors

/** What the scanner needs from the system, in one sentence of its own before the camera permission is asked. */
sealed interface CameraAccess {
    data object Unknown : CameraAccess

    data object Granted : CameraAccess

    data object Refused : CameraAccess
}

/**
 * The QR scanner: asks for the camera with one sentence, shows the preview while it is granted, hands the
 * first readable text to [onText]. Without the camera, [onTypeInstead] is the way on.
 */
@Composable
fun QrScanner(onText: (String) -> Unit, onTypeInstead: () -> Unit, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    var access by remember {
        mutableStateOf<CameraAccess>(
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) CameraAccess.Granted else CameraAccess.Unknown,
        )
    }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        access = if (granted) CameraAccess.Granted else CameraAccess.Refused
    }
    Box(modifier.fillMaxSize()) {
        when (access) {
            CameraAccess.Granted -> CameraPreview(onText)
            CameraAccess.Unknown -> Rationale(stringResource(R.string.scan_camera_why), stringResource(R.string.scan_camera_allow)) { launcher.launch(Manifest.permission.CAMERA) }
            CameraAccess.Refused -> Rationale(stringResource(R.string.scan_camera_refused), stringResource(R.string.scan_type_link), onTypeInstead)
        }
    }
}

@Composable
private fun Rationale(text: String, action: String, onAction: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(Space.s24),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(Space.s16, Alignment.CenterVertically),
    ) {
        Text(text, style = MokunText.chrome(TypeSize.body, color = MokunTheme.colors.ink), textAlign = TextAlign.Center)
        MokunButton(action, onAction, look = ButtonLook.Prominent)
    }
}

@Composable
private fun CameraPreview(onText: (String) -> Unit) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current
    val executor = remember { Executors.newSingleThreadExecutor() }
    val decoder = remember { QrDecoder() }
    DisposableEffect(lifecycle) {
        onDispose {
            executor.shutdown()
        }
    }
    AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { ctx ->
            val view = PreviewView(ctx)
            val future = ProcessCameraProvider.getInstance(ctx)
            future.addListener({
                val provider = future.get()
                val preview = Preview.Builder().build().also { it.surfaceProvider = view.surfaceProvider }
                val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
                analysis.setAnalyzer(executor) { image ->
                    val plane = image.planes[0]
                    val bytes = ByteArray(plane.buffer.remaining()).also { plane.buffer.get(it) }
                    val text = decoder.decode(bytes, plane.rowStride, image.height)
                    image.close()
                    if (text != null) ContextCompat.getMainExecutor(ctx).execute { onText(text) }
                }
                provider.unbindAll()
                provider.bindToLifecycle(lifecycle, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
            }, ContextCompat.getMainExecutor(context))
            view
        },
    )
}

/** Reads a QR code from the luminance plane of a camera frame. */
class QrDecoder {
    private val reader = MultiFormatReader().apply {
        setHints(mapOf(DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE), DecodeHintType.TRY_HARDER to true))
    }

    fun decode(luminance: ByteArray, width: Int, height: Int): String? = try {
        val source = PlanarYUVLuminanceSource(luminance, width, height, 0, 0, width, height, false)
        reader.decodeWithState(BinaryBitmap(HybridBinarizer(source))).text
    } catch (_: com.google.zxing.ReaderException) {
        null
    } finally {
        reader.reset()
    }
}
