package app.mokun.companion.share

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import app.mokun.companion.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The share sheet's entry (SHR-1). It has no screen of its own: it copies what was shared into the inbox,
 * off the main thread, then brings the app to the front where the shell opens a new draft. A share it cannot
 * keep says so in one line and changes nothing.
 */
class ShareActivity : Activity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val incoming = intent
        if (!ShareIntents.accepts(incoming)) {
            finish()
            return
        }
        val inbox = ShareStorage.inbox(this)
        scope.launch {
            val content = withContext(Dispatchers.IO) { ShareIntents.read(this@ShareActivity, incoming) }
            val kept = inbox.store(content.subject, content.text, content.sources)
            if (kept == null) {
                Toast.makeText(this@ShareActivity, R.string.share_nothing_kept, Toast.LENGTH_LONG).show()
            } else {
                if (kept.manifest.skipped + content.refused > 0) Toast.makeText(this@ShareActivity, R.string.share_some_left_out, Toast.LENGTH_LONG).show()
                packageManager.getLaunchIntentForPackage(packageName)?.let {
                    startActivity(it.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra(EXTRA_SHARE, kept.id))
                }
            }
            finish()
        }
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        /** Carried by the launch intent so the shell knows a share is waiting; the inbox holds the share itself. */
        const val EXTRA_SHARE: String = "app.mokun.companion.extra.SHARE"
    }
}
