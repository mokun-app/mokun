package app.mokun.companion.drawer

import app.mokun.client.connection.ConnectionState
import app.mokun.client.wire.CompanionState
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.chats.CodeCatalog
import app.mokun.companion.graph.HostCaller
import app.mokun.companion.graph.HostReply
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

@OptIn(ExperimentalCoroutinesApi::class)
class DrawerViewModelTest {
    private val dispatcher = StandardTestDispatcher()

    @BeforeTest
    fun before() = Dispatchers.setMain(dispatcher)

    @AfterTest
    fun after() = Dispatchers.resetMain()

    @Test
    fun `the code row appears by itself once the computer answers after a cold start`() = runTest(dispatcher) {
        val link = MutableStateFlow<ConnectionState>(ConnectionState.Idle)
        val reply = Json.parseToJsonElement("""{"enabled":true,"projects":[{"projectId":"p1","name":"garden-planner","live":false}]}""") as JsonObject
        val host = HostCaller { method, _ ->
            if (method == "listCodeProjects" && link.value == ConnectionState.Connected) HostReply.Ok(reply) else HostReply.Failed
        }
        val model = DrawerViewModel(ChatListRepository(host), CodeCatalog(host), MutableStateFlow(CompanionState()), link)
        model.refreshQuietly()
        advanceUntilIdle()
        assertFalse(model.ui.value.showsCode)
        link.value = ConnectionState.Connected
        advanceUntilIdle()
        assertTrue(model.ui.value.showsCode)
    }
}
