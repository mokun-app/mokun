package app.mokun.companion.notify

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import app.mokun.companion.R

/**
 * The foreground service that keeps the process, and so the socket, alive while a run works and the app is out
 * of sight. It holds nothing itself: [RunServiceBridge] hands it the notification, and the controller stops it
 * when the run ends.
 */
class RunService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = RunServiceBridge.latest() ?: run {
            stopSelf()
            return START_NOT_STICKY
        }
        startForeground(RunNoticeBuilder.ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        if (!RunServiceBridge.reachedForeground()) stopSelf(startId)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        RunServiceBridge.destroyed()
        super.onDestroy()
    }
}

/** The one place the controller and the service meet; both live in the app's process. */
object RunServiceBridge {
    private var pending: Notification? = null
    private var stopRequested = false
    private var inForeground = false

    /** The person (or the system) ended the service without the controller asking. */
    @Volatile var endedBySystem: Boolean = false
        private set

    @Synchronized
    fun offer(notification: Notification) {
        pending = notification
        stopRequested = false
    }

    @Synchronized
    internal fun latest(): Notification? = pending

    /** The service stands in the foreground; false when its run ended before it got there, so it has to leave again. */
    @Synchronized
    internal fun reachedForeground(): Boolean {
        inForeground = true
        return !stopRequested
    }

    /**
     * True when the service may be stopped now. One that was started but has not reached the foreground must not
     * be: the system ends the whole app for a promised foreground service that never came. It stops itself then.
     */
    @Synchronized
    fun mayStopNow(): Boolean {
        stopRequested = true
        return inForeground
    }

    @Synchronized
    internal fun destroyed() {
        inForeground = false
        if (!stopRequested) endedBySystem = true
    }

    fun clearEndedBySystem() {
        endedBySystem = false
    }
}

/** The ongoing notice as the system draws it. */
object RunNoticeBuilder {
    const val ID: Int = 2

    fun build(context: Context, status: RunStatus, hostId: String): Notification {
        val working = context.getString(R.string.notify_run_working)
        val detail = when {
            status.count > 1 -> context.resources.getQuantityString(R.plurals.notify_run_many, status.count, status.count)
            else -> status.title
        }
        val lockScreen = Notification.Builder(context, app.mokun.kit.notify.NoticeChannel.Run.id)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.app_name))
            .setContentText(working)
            .build()
        return Notification.Builder(context, app.mokun.kit.notify.NoticeChannel.Run.id)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(working)
            .apply { detail?.let { setContentText(it) } }
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(lockScreen)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
            .setProgress(status.progress?.total ?: 0, status.progress?.done ?: 0, status.progress == null)
            .setContentIntent(NotificationTap.pending(context, ID, hostId, status.sessionId))
            .build()
    }
}

/** [RunNotifier] over the real service. */
class SystemRunNotifier(private val context: Context, private val hostId: () -> String) : RunNotifier {
    override fun start(status: RunStatus) {
        NotifyChannels.ensure(context)
        RunServiceBridge.offer(RunNoticeBuilder.build(context, status, hostId()))
        context.startForegroundService(Intent(context, RunService::class.java))
    }

    override fun update(status: RunStatus) {
        context.getSystemService(android.app.NotificationManager::class.java).notify(RunNoticeBuilder.ID, RunNoticeBuilder.build(context, status, hostId()))
    }

    override fun stop() {
        if (RunServiceBridge.mayStopNow()) context.stopService(Intent(context, RunService::class.java))
    }
}
