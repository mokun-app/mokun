package app.mokun.companion.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.lifecycle.HasDefaultViewModelProviderFactory
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.CreationExtras
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.mokun.companion.graph.SessionLife

/**
 * The view models of the screens over one computer's session, in a store of that session: a view model
 * captures the session's connection and chat list, so it must not be handed to the next session. A store
 * whose session ended is cleared when another is asked for; all of them go with the activity.
 */
class SessionViewModelStores : ViewModel() {
    private val stores = LinkedHashMap<SessionLife, ViewModelStore>()

    fun of(life: SessionLife): ViewModelStore {
        stores.keys.filter { it !== life && it.ended }.forEach { stores.remove(it)?.clear() }
        return stores.getOrPut(life) { ViewModelStore() }
    }

    public override fun onCleared() {
        stores.values.forEach(ViewModelStore::clear)
        stores.clear()
    }
}

/** The session's [store] with the activity's factory and extras, so saved state still survives the process. */
private class SessionViewModelOwner(
    override val viewModelStore: ViewModelStore,
    private val parent: HasDefaultViewModelProviderFactory,
) : ViewModelStoreOwner, HasDefaultViewModelProviderFactory {
    override val defaultViewModelProviderFactory: ViewModelProvider.Factory get() = parent.defaultViewModelProviderFactory
    override val defaultViewModelCreationExtras: CreationExtras get() = parent.defaultViewModelCreationExtras
}

/** Every `viewModel()` inside [content] belongs to the session of [life]. */
@Composable
fun SessionScope(life: SessionLife, content: @Composable () -> Unit) {
    val activity = checkNotNull(LocalViewModelStoreOwner.current)
    val stores: SessionViewModelStores = viewModel(factory = viewModelFactory { initializer { SessionViewModelStores() } })
    val store = stores.of(life)
    val owner = remember(activity, store) { SessionViewModelOwner(store, activity as HasDefaultViewModelProviderFactory) }
    CompositionLocalProvider(LocalViewModelStoreOwner provides owner, content = content)
}
