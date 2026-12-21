package app.mokun.companion.pairing

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import java.security.MessageDigest

/**
 * The last link this phone paired with. A task keeps the link that started it, and Android hands it over again
 * when the task is rebuilt (reopened from Recents, the first start after an update); its code works once, so
 * that is not a request to pair. Only a digest is kept: the link carries a secret.
 */
class UsedPairingLink(private val prefs: SharedPreferences) {
    constructor(context: Context) : this(context.getSharedPreferences(FILE, Context.MODE_PRIVATE))

    fun mark(link: String) = prefs.edit { putString(KEY, digest(link)) }

    fun isUsed(link: String): Boolean = prefs.getString(KEY, null) == digest(link)

    private fun digest(link: String): String =
        MessageDigest.getInstance("SHA-256").digest(link.trim().toByteArray()).joinToString("") { "%02x".format(it) }

    private companion object {
        const val FILE = "pairing"
        const val KEY = "used-link"
    }
}
