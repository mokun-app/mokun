package app.mokun.companion.share

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import app.mokun.kit.share.ShareIntake
import java.io.File
import kotlinx.coroutines.Dispatchers

/** What a `SEND` or `SEND_MULTIPLE` intent offers, as the inbox copies it. */
internal class SharedContent(val subject: String?, val text: String?, val sources: List<ShareSource>, val refused: Int)

internal object ShareIntents {
    fun accepts(intent: Intent?): Boolean = intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE

    /** Reads the intent; an address that is not another app's `content://` one is refused, never opened. */
    fun read(context: Context, intent: Intent): SharedContent {
        val uris = streams(intent)
        val allowed = uris.filter { ShareIntake.acceptsUri(it.scheme, it.authority, context.packageName) }
        val resolver = context.contentResolver
        return SharedContent(
            subject = intent.getStringExtra(Intent.EXTRA_SUBJECT),
            text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
            sources = allowed.map { source(resolver, it, intent.type) },
            refused = uris.size - allowed.size,
        )
    }

    @Suppress("DEPRECATION")
    private fun streams(intent: Intent): List<Uri> {
        val listed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                ?: intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)?.let { listOf(it) }
        } else {
            intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) ?: (intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))?.let { listOf(it) }
        }
        val clip = intent.clipData?.let { data -> (0 until data.itemCount).mapNotNull { data.getItemAt(it).uri } }
        return (listed ?: clip).orEmpty().distinct()
    }

    private fun source(resolver: ContentResolver, uri: Uri, intentType: String?): ShareSource {
        var name: String? = null
        var size: Long? = null
        runCatching {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    name = cursor.getString(0)
                    size = if (cursor.isNull(1)) null else cursor.getLong(1)
                }
            }
        }
        val type = runCatching { resolver.getType(uri) }.getOrNull() ?: intentType?.takeIf { '*' !in it }
        return ShareSource(name ?: uri.lastPathSegment, type, size) { resolver.openInputStream(uri) }
    }
}

internal object ShareStorage {
    @Volatile private var inbox: ShareInbox? = null

    /** The one inbox of this process, under app-private storage that no backup takes. */
    fun inbox(context: Context): ShareInbox = inbox ?: synchronized(this) {
        inbox ?: ShareInbox(File(context.applicationContext.noBackupFilesDir, "share-inbox"), Dispatchers.IO).also { inbox = it }
    }
}
