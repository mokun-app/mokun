package app.mokun.companion.settings

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.StopReason
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before

@OptIn(ExperimentalCoroutinesApi::class)
class SettingsTest {
    private val dispatcher = StandardTestDispatcher()
    private val facts = AppFacts("1.0", 7, hasNotices = false)

    @Before
    fun before() = Dispatchers.setMain(dispatcher)

    @After
    fun after() = Dispatchers.resetMain()

    private fun TestScope.model(prefs: AppPreferences, state: MutableStateFlow<ConnectionState>): SettingsViewModel {
        val model = SettingsViewModel(prefs, "Studio", state, facts)
        backgroundScope.launch { model.ui.collect { } }
        return model
    }

    @Test
    fun `a choice reaches the page and the store`() = runTest(dispatcher) {
        val prefs = MemoryAppPreferences()
        val model = model(prefs, MutableStateFlow(ConnectionState.Connected))
        model.setAppearance(Appearance.Dark)
        model.setChatTextSize(20)
        model.setHaptics(false)
        val ui = model.ui.first { it.prefs.appearance == Appearance.Dark && it.prefs.chatTextSize == 20 && !it.prefs.haptics }
        assertEquals("1.0 (7)", ui.versionLine)
        assertEquals(LinkStatus.Connected, ui.link)
    }

    @Test
    fun `the connection line follows the computer, down and up`() = runTest(dispatcher) {
        val state = MutableStateFlow<ConnectionState>(ConnectionState.Connecting())
        val model = model(MemoryAppPreferences(), state)
        assertEquals(LinkStatus.Connecting, model.ui.first { it.link == LinkStatus.Connecting }.link)
        state.value = ConnectionState.Stopped(StopReason.TokenRevoked)
        assertEquals(LinkStatus.NotConnected, model.ui.first { it.link == LinkStatus.NotConnected }.link)
        state.value = ConnectionState.Connected
        assertEquals(LinkStatus.Connected, model.ui.first { it.link == LinkStatus.Connected }.link)
    }

    @Test
    fun `the text size never leaves the slider's range`() = runBlocking {
        val prefs = MemoryAppPreferences()
        prefs.setChatTextSize(99)
        assertEquals(ChatTextSize.MAX, prefs.prefs.first().chatTextSize)
        prefs.setChatTextSize(1)
        assertEquals(ChatTextSize.MIN, prefs.prefs.first().chatTextSize)
    }

    @Test
    fun `appearance follows the system only on System`() {
        assertTrue(Appearance.System.isDark(true))
        assertFalse(Appearance.System.isDark(false))
        assertFalse(Appearance.Light.isDark(true))
        assertTrue(Appearance.Dark.isDark(false))
    }

    @Test
    fun `what was chosen is read back from disk, and a value this build does not know reads as its default`() = runBlocking {
        val file = File.createTempFile("app", ".preferences_pb").also { it.delete(); it.deleteOnExit() }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        try {
            val store = PreferenceDataStoreFactory.create(scope = scope) { file }
            val prefs = StoredAppPreferences(store)
            assertEquals(AppPrefs(), prefs.prefs.first())
            prefs.setAppearance(Appearance.Light)
            prefs.setChatTextSize(21)
            prefs.setHaptics(false)
            assertEquals(AppPrefs(Appearance.Light, 21, false), prefs.prefs.first())
            store.edit { it[stringPreferencesKey("appearance")] = "Sepia"; it[intPreferencesKey("chat_text_size")] = 90 }
            assertEquals(AppPrefs(Appearance.System, ChatTextSize.MAX, false), prefs.prefs.first())
        } finally {
            scope.cancel()
        }
    }
}
