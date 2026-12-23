package app.mokun.companion.shell

import androidx.lifecycle.SavedStateHandle
import app.mokun.client.connection.ConnectionState
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.support.TestHosts
import kotlin.test.assertEquals
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ShellViewModelTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)

    @Before
    fun setUp() = Dispatchers.setMain(Dispatchers.Unconfined)

    @After
    fun tearDown() {
        scope.cancel()
        Dispatchers.resetMain()
    }

    @Test
    fun `a chat opened before the list was read takes its row once it is there`() = runBlocking {
        val chats = TestHosts.handle(scope, listOf(SessionSummary(id = "c1", title = "Trip plan"))).chats
        val model = ShellViewModel(SavedStateHandle(), chats, MutableStateFlow(ConnectionState.Idle), MutableStateFlow(null), MutableStateFlow(CompanionState()))
        model.arriveAt(ChatTarget.Chat(SessionSummary(id = "c1")))
        chats.refresh()
        assertEquals("Trip plan", (model.target.value as ChatTarget.Chat).session.title)
    }
}
