package app.mokun.companion.support

import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.captureToImage
import java.io.File

/** Writes what a test rendered to `app/build/shots/<name>.png`, to be looked at. */
object Shots {
    private val dir = File("build/shots").apply { mkdirs() }

    fun save(node: SemanticsNodeInteraction, name: String) {
        File(dir, "$name.png").outputStream().use { node.captureToImage().asAndroidBitmap().compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
    }
}
