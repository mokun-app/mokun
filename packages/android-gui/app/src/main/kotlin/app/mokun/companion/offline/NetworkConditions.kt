package app.mokun.companion.offline

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import app.mokun.kit.offline.OfflinePrefetch

/** Reads the facts [OfflinePrefetch.allows] decides on from the system: a validated network, whether it is metered, data saver. */
class NetworkConditions(context: Context) {
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)

    /** [inWindow]: the app is in front, or a background refresh was granted. */
    fun now(inWindow: Boolean): OfflinePrefetch.Conditions {
        val network = connectivity.activeNetwork
        val caps = network?.let(connectivity::getNetworkCapabilities)
        val connected = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
        return OfflinePrefetch.Conditions(
            inWindow = inWindow,
            connected = connected,
            metered = connectivity.isActiveNetworkMetered,
            dataSaver = connectivity.restrictBackgroundStatus != ConnectivityManager.RESTRICT_BACKGROUND_STATUS_DISABLED,
        )
    }
}
