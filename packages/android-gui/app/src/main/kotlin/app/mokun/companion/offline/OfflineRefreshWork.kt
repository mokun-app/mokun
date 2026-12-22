package app.mokun.companion.offline

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequest
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.mokun.companion.MokunApplication
import app.mokun.kit.offline.OfflinePrefetch
import java.util.concurrent.TimeUnit

/**
 * Keeps the offline copy current while the app is closed: about every [OfflinePrefetch.REFRESH_MINUTES]
 * minutes, on an unmetered network and a battery that is not low, the selected computer is connected and
 * the connect's quiet work runs: lists, the messages that waited, the newest chats. The system picks the time.
 */
object OfflineRefreshWork {
    const val NAME = "offline-refresh"

    fun request(): PeriodicWorkRequest =
        PeriodicWorkRequestBuilder<OfflineRefreshWorker>(OfflinePrefetch.REFRESH_MINUTES, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).setRequiresBatteryNotLow(true).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, OfflinePrefetch.REFRESH_MINUTES, TimeUnit.MINUTES)
            .build()

    /** Queues the refresh once; asking again keeps the one that is waiting. */
    fun schedule(context: Context) {
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, request())
    }
}

/** One refresh; a computer that does not answer is not a failure, the next period tries again. */
class OfflineRefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        (applicationContext as? MokunApplication)?.graph?.refreshInBackground()
        return Result.success()
    }
}
