package app.mokun.companion.notify

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import app.mokun.kit.notify.Notice
import app.mokun.kit.notify.NoticeChannel
import app.mokun.kit.notify.NoticeKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class SystemNoticeSinkTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val manager = context.getSystemService(NotificationManager::class.java)
    private val sink = SystemNoticeSink(context, hostId = { "host-1" })

    private fun notice(kind: NoticeKind = NoticeKind.RUN_DONE, id: String = "run.a") = Notice(id, kind, "Quarterly plan", null, "a")

    @Test
    fun `the four channels exist with the sound each deserves`() {
        NotifyChannels.ensure(context)
        val byId = manager.notificationChannels.associateBy { it.id }
        assertEquals(setOf("asks", "results", "automations", "run"), byId.keys)
        assertEquals(NotificationManager.IMPORTANCE_HIGH, byId.getValue("asks").importance)
        assertEquals(NotificationManager.IMPORTANCE_LOW, byId.getValue("run").importance)
        assertTrue(byId.values.all { it.lockscreenVisibility == Notification.VISIBILITY_PRIVATE })
    }

    @Test
    fun `a notice shows its chat in full and only kind and app name on the lock screen`() {
        val built = sink.build(notice(), hidden = false)
        assertEquals("Quarterly plan", built.extras.getString(Notification.EXTRA_TITLE))
        assertEquals(Notification.VISIBILITY_PRIVATE, built.visibility)
        val publicVersion = built.publicVersion
        assertNotNull(publicVersion)
        assertEquals(context.getString(app.mokun.companion.R.string.app_name), publicVersion.extras.getString(Notification.EXTRA_TITLE))
        assertEquals(context.getString(app.mokun.companion.R.string.notify_done), publicVersion.extras.getString(Notification.EXTRA_TEXT))
        assertFalse(publicVersion.extras.getString(Notification.EXTRA_TEXT).orEmpty().contains("Quarterly"))
    }

    @Test
    fun `a hidden chat shows no content even on the unlocked screen`() {
        val built = sink.build(notice(), hidden = true)
        assertFalse(built.extras.getString(Notification.EXTRA_TITLE).orEmpty().contains("Quarterly"))
        assertFalse(built.extras.getString(Notification.EXTRA_TEXT).orEmpty().contains("Quarterly"))
    }

    @Test
    fun `posting keeps one notification per id and cancelling removes it`() {
        shadowOf(manager).setNotificationsEnabled(true)
        sink.post(notice(), hidden = false)
        sink.post(notice(), hidden = false)
        sink.post(notice(NoticeKind.APPROVAL, "chat.a.permission"), hidden = false)
        assertEquals(2, shadowOf(manager).allNotifications.size)
        sink.cancel(listOf("run.a"))
        assertEquals(1, shadowOf(manager).allNotifications.size)
    }

    @Test
    fun `a tap carries the computer and the chat back into the app`() {
        val intent = NotificationTap.intent(context, "host-1", "a")
        assertEquals(NotificationTap("host-1", "a"), NotificationTap.parse(intent))
        assertNull(NotificationTap.parse(android.content.Intent()))
    }

    @Test
    fun `the ongoing notice is ongoing, private, and reads progress`() {
        val built = RunNoticeBuilder.build(context, RunStatus(1, "a", "Quarterly plan", app.mokun.kit.notify.RunNotice.Progress(1, 4)), "host-1")
        assertTrue(built.flags and Notification.FLAG_ONGOING_EVENT != 0)
        assertEquals(4, built.extras.getInt(Notification.EXTRA_PROGRESS_MAX))
        assertEquals(1, built.extras.getInt(Notification.EXTRA_PROGRESS))
        assertEquals(NoticeChannel.Run.id, built.channelId)
        assertEquals(context.getString(app.mokun.companion.R.string.app_name), built.publicVersion.extras.getString(Notification.EXTRA_TITLE))
    }
}
