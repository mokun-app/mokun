package app.mokun.client

import app.mokun.client.state.StateStore
import kotlin.coroutines.CoroutineContext
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

class StateStoreTest {
    @Test
    fun `the typed view is decoded on the dispatcher it was given`() {
        var runs = 0
        val decoder = object : CoroutineDispatcher() {
            override fun dispatch(context: CoroutineContext, block: Runnable) {
                runs++
                block.run()
            }
        }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val store = StateStore(scope, decodeOn = decoder)
        val before = runs
        store.adoptFrame(buildJsonObject { put("sessionId", "s1") }, 1)
        assertTrue(runs > before)
        assertEquals("s1", store.state.value.sessionId)
        scope.cancel()
    }
}
