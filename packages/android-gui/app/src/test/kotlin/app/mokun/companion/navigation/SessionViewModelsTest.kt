package app.mokun.companion.navigation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import app.mokun.companion.graph.SessionLife
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotSame
import kotlin.test.assertSame

class SessionViewModelsTest {
    private class Held : ViewModel() {
        var cleared = 0

        public override fun onCleared() {
            cleared++
        }
    }

    private val factory = object : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = Held() as T
    }

    private val stores = SessionViewModelStores()

    private fun held(store: ViewModelStore): Held = ViewModelProvider(
        object : ViewModelStoreOwner {
            override val viewModelStore = store
        },
        factory,
    ).get("drawer-h1", Held::class.java)

    @Test
    fun `the session that follows gets its own view models and the ended one's are cleared`() {
        val first = SessionLife()
        val old = held(stores.of(first))
        assertSame(old, held(stores.of(first)))

        first.end()
        val second = SessionLife()
        assertNotSame(old, held(stores.of(second)))
        assertEquals(1, old.cleared)
    }

    @Test
    fun `a session still running keeps its view models, and the activity's end clears them all`() {
        val first = SessionLife()
        val one = held(stores.of(first))
        val two = held(stores.of(SessionLife()))
        assertEquals(0, one.cleared)
        stores.onCleared()
        assertEquals(1, one.cleared)
        assertEquals(1, two.cleared)
    }
}
