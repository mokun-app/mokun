package app.mokun.companion.files

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** How a copy of a file is given to another app: one file, one grant, nothing else of the app's folders. */
internal interface FileHandoff {
    /** Opens the share sheet for [file]; false when no sheet could start. */
    fun share(file: File, mime: String): Boolean

    /** Opens [file] in an app that handles [mime]; false when none does. */
    fun open(file: File, mime: String): Boolean

    /** Removes copies older than the grace period; run off the main thread. */
    suspend fun sweep()
}

/** The platform's way: a `FileProvider` URI with a read grant for exactly this file. */
internal class SystemFileHandoff(private val context: Context, private val authority: String = "${context.packageName}.files") : FileHandoff {
    override fun share(file: File, mime: String): Boolean {
        val uri = uriFor(file) ?: return false
        val send = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri(file.name, uri)
        return launch(Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
    }

    override fun open(file: File, mime: String): Boolean {
        val uri = uriFor(file) ?: return false
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        view.clipData = ClipData.newRawUri(file.name, uri)
        return launch(view)
    }

    override suspend fun sweep() = withContext(Dispatchers.IO) { FileCopies.sweep(FileCopies.folder(context)) }

    private fun uriFor(file: File): Uri? = runCatching { FileProvider.getUriForFile(context, authority, file) }.getOrNull()

    private fun launch(intent: Intent): Boolean = try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: ActivityNotFoundException) {
        false
    } catch (_: SecurityException) {
        false
    }
}

/** The one folder copies live in (the `FileProvider`'s `shared-files` cache path), and how long they stay. */
internal object FileCopies {
    /** A receiving app may still be reading a copy when the viewer closes: it stays this long. */
    const val GRACE_MILLIS = 30L * 60 * 1000

    fun folder(context: Context): File = File(context.cacheDir, "shared-files")

    /** Removes the copy folders whose last change is older than [graceMillis]. */
    fun sweep(root: File, now: Long = System.currentTimeMillis(), graceMillis: Long = GRACE_MILLIS) {
        root.listFiles()?.filter { now - it.lastModified() > graceMillis }?.forEach { runCatching { it.deleteRecursively() } }
    }
}
