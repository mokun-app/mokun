package app.mokun.kit.notify

import app.mokun.kit.contracts.NotificationLevels.Level
import app.mokun.kit.notify.NotificationPermission.Status
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class NotificationPermissionTest {
    @Test
    fun statusFollowsWhatTheSystemAllowsAndWhetherWeAsked() {
        assertEquals(Status.Granted, NotificationPermission.status(needsPrompt = true, enabled = true, asked = false))
        assertEquals(Status.CanAsk, NotificationPermission.status(needsPrompt = true, enabled = false, asked = false))
        assertEquals(Status.OpenSystemSettings, NotificationPermission.status(needsPrompt = true, enabled = false, asked = true))
        assertEquals(Status.OpenSystemSettings, NotificationPermission.status(needsPrompt = false, enabled = false, asked = false))
    }

    @Test
    fun theAskComesOnlyWhenNotificationsCouldBePosted() {
        assertTrue(NotificationPermission.shouldAskNow(Status.CanAsk, Level.ALL))
        assertTrue(NotificationPermission.shouldAskNow(Status.CanAsk, Level.IMPORTANT))
        assertFalse(NotificationPermission.shouldAskNow(Status.CanAsk, Level.OFF))
        assertFalse(NotificationPermission.shouldAskNow(Status.Granted, Level.ALL))
        assertFalse(NotificationPermission.shouldAskNow(Status.OpenSystemSettings, Level.ALL))
    }
}
