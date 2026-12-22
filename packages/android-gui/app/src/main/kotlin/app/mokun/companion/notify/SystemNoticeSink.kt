package app.mokun.companion.notify

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import app.mokun.companion.R
import app.mokun.kit.notify.Notice
import app.mokun.kit.notify.NoticeChannel

/**
 * Posts notices to the system. One notification per stable id (the tag), grouped per chat, private on the
 * lock screen: there the person sees the app name and the kind, nothing of the chat. Nothing is posted while
 * the person has switched notifications off for the app.
 */
class SystemNoticeSink(private val context: Context, private val hostId: () -> String) : NoticeSink {
    private val manager = context.getSystemService(NotificationManager::class.java)
    private val text = NoticeText(context)

    override fun post(notice: Notice, hidden: Boolean) {
        if (!manager.areNotificationsEnabled()) return
        NotifyChannels.ensure(context)
        manager.notify(notice.id, NOTICE_ID, build(notice, hidden))
    }

    override fun cancel(ids: Collection<String>) {
        for (id in ids) manager.cancel(id, NOTICE_ID)
    }

    internal fun build(notice: Notice, hidden: Boolean): Notification {
        val kindLine = text.kindLine(notice.kind)
        val lockScreen = Notification.Builder(context, notice.kind.channel.id)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.app_name))
            .setContentText(kindLine)
            .build()
        val builder = Notification.Builder(context, notice.kind.channel.id)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(if (hidden) context.getString(R.string.app_name) else text.title(notice))
            .setContentText(if (hidden) kindLine else text.body(notice))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(lockScreen)
            .setCategory(categoryOf(notice))
            .setAutoCancel(true)
            .setContentIntent(NotificationTap.pending(context, notice.id.hashCode(), hostId(), notice.sessionId))
        notice.sessionId?.let { builder.setGroup("chat:$it") }
        return builder.build()
    }

    private fun categoryOf(notice: Notice): String =
        if (notice.kind.channel == NoticeChannel.Asks) Notification.CATEGORY_MESSAGE else Notification.CATEGORY_STATUS

    private companion object {
        const val NOTICE_ID = 1
    }
}
