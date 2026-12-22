package app.mokun.companion.notify

import app.mokun.kit.notify.NotificationPermission.Status
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

private class FakeSystem(var enabled: Boolean = false, override val needsPrompt: Boolean = true) : PostingSystem {
    var prompts = 0
    var settingsOpened = 0

    override fun enabled() = enabled

    override fun requestPrompt() {
        prompts++
    }

    override fun openSystemSettings() {
        settingsOpened++
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class NotificationAskerTest {
    @Test
    fun `the first message raises our sentence once, and Allow raises the system prompt`() = runTest {
        val prefs = MemoryNotifyPreferences()
        val system = FakeSystem()
        val asker = NotificationAsker(prefs, system, this)
        asker.onFirstUsefulMoment(computerSetting = null)
        runCurrent()
        assertTrue(asker.asking.value)
        asker.allow()
        runCurrent()
        assertFalse(asker.asking.value)
        assertEquals(1, system.prompts)
        asker.onFirstUsefulMoment(null)
        runCurrent()
        assertFalse(asker.asking.value)
    }

    @Test
    fun `not now is remembered and nothing is asked again from a message`() = runTest {
        val prefs = MemoryNotifyPreferences()
        val asker = NotificationAsker(prefs, FakeSystem(), this)
        asker.onFirstUsefulMoment(null)
        runCurrent()
        asker.notNow()
        runCurrent()
        assertTrue(prefs.prefs.first().asked)
        asker.onFirstUsefulMoment(null)
        runCurrent()
        assertFalse(asker.asking.value)
    }

    @Test
    fun `nothing is asked when the level is off or the system already allows it`() = runTest {
        val off = NotificationAsker(MemoryNotifyPreferences(NotifyPrefs(choice = NotifyChoice.Off)), FakeSystem(), this)
        off.onFirstUsefulMoment(null)
        val allowed = NotificationAsker(MemoryNotifyPreferences(), FakeSystem(enabled = true), this)
        allowed.onFirstUsefulMoment(null)
        runCurrent()
        assertFalse(off.asking.value)
        assertFalse(allowed.asking.value)
    }

    @Test
    fun `after a refusal the settings row leads to the system page`() = runTest {
        val system = FakeSystem()
        val asker = NotificationAsker(MemoryNotifyPreferences(NotifyPrefs(asked = true)), system, this)
        assertEquals(Status.OpenSystemSettings, asker.status(asked = true))
        asker.fromSettings(asked = true)
        assertEquals(1, system.settingsOpened)
        assertEquals(0, system.prompts)
    }

    @Test
    fun `the computer's level is followed unless the phone chose its own`() {
        assertEquals(app.mokun.kit.contracts.NotificationLevels.Level.OFF, NotifyChoice.Computer.level("off"))
        assertEquals(app.mokun.kit.contracts.NotificationLevels.Level.ALL, NotifyChoice.All.level("off"))
        assertEquals(NotifyChoice.Computer, NotifyChoice.of("nonsense"))
    }
}
