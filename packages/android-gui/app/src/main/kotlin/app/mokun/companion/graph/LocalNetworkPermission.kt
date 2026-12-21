package app.mokun.companion.graph

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import app.mokun.client.connection.LocalNetworkAccess
import app.mokun.client.connection.LocalNetworkStatus

/** What the system says about the local network permission: its state and whether it was asked already. */
interface PermissionSource {
    /** The permission exists on this system version (it does from the API level that ships it). */
    val exists: Boolean

    val granted: Boolean

    /** The person was shown the system prompt at least once. */
    var asked: Boolean
}

/**
 * The local network permission as the connection layer reads it (AND-1). The system only reports a
 * refusal as a timeout, so the state is read here before any connect.
 */
class AndroidLocalNetworkAccess(private val source: PermissionSource) : LocalNetworkAccess {
    override fun status(): LocalNetworkStatus = when {
        !source.exists || source.granted -> if (source.exists) LocalNetworkStatus.Granted else LocalNetworkStatus.NotRequired
        source.asked -> LocalNetworkStatus.Denied
        else -> LocalNetworkStatus.NotAsked
    }
}

/** The platform's answer, with the "asked" flag kept in the app's own preferences. */
class SystemPermissionSource(private val context: Context) : PermissionSource {
    private val prefs = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    override val exists: Boolean get() = Build.VERSION.SDK_INT >= API_WITH_PERMISSION

    override val granted: Boolean
        get() = context.checkSelfPermission(PERMISSION) == PackageManager.PERMISSION_GRANTED

    override var asked: Boolean
        get() = prefs.getBoolean(KEY, false)
        set(value) = prefs.edit().putBoolean(KEY, value).apply()

    companion object {
        /** The permission of the platform that made the local network a runtime permission (Android 17). */
        const val PERMISSION: String = Manifest.permission.ACCESS_LOCAL_NETWORK
        private const val API_WITH_PERMISSION = 37
        private const val FILE = "local-network"
        private const val KEY = "asked"
    }
}
