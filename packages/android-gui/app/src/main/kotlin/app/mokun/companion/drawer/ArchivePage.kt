package app.mokun.companion.drawer

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.chats.ChatListLayout
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.chats.ChatRowAction
import app.mokun.companion.navigation.pageEnd
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.components.EmptyState
import app.mokun.design.components.keyedItems
import app.mokun.design.icons.AppGlyphs
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** The archived chats, restore and delete from here. */
class ArchiveViewModel(private val chats: ChatListRepository) : ViewModel() {
    val rows: StateFlow<List<SessionSummary>> = chats.sessions.map { ChatListLayout.archived(it) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())

    private val reading = MutableStateFlow(false)

    /** True while the list is read again from the computer. */
    val refreshing: StateFlow<Boolean> = reading.asStateFlow()

    fun refresh() {
        if (reading.value) return
        viewModelScope.launch {
            reading.value = true
            try {
                chats.refresh()
            } finally {
                reading.value = false
            }
        }
    }

    fun restore(session: SessionSummary) {
        viewModelScope.launch { chats.setArchived(session.id, false) }
    }

    fun delete(session: SessionSummary) {
        viewModelScope.launch { chats.delete(session.id) }
    }

    fun rename(session: SessionSummary, title: String) {
        viewModelScope.launch { chats.rename(session.id, title) }
    }
}

/** The Archive page: archived chats, each openable, with the row menu (restore, rename, delete). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ArchivePage(host: HostHandle, shell: ShellActions, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val vm: ArchiveViewModel = viewModel(key = "archive-${host.host.id}", factory = viewModelFactory { initializer { ArchiveViewModel(host.chats) } })
    val rows by vm.rows.collectAsState()
    var dialog by remember { mutableStateOf<RowDialog?>(null) }
    val callbacks = remember(vm) {
        object : ChatRowCallbacks {
            override fun open(session: SessionSummary) = shell.openChat(session)

            override fun perform(action: ChatRowAction, session: SessionSummary) = when (action) {
                ChatRowAction.Restore -> vm.restore(session)
                ChatRowAction.Rename -> dialog = RowDialog.Rename(session)
                ChatRowAction.Delete -> dialog = RowDialog.Delete(session)
                else -> Unit
            }
        }
    }
    val refreshing by vm.refreshing.collectAsState()
    PullToRefreshBox(isRefreshing = refreshing, onRefresh = vm::refresh, modifier = modifier.fillMaxSize()) {
        if (rows.isEmpty()) {
            Box(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), contentAlignment = Alignment.Center) {
                EmptyState(stringResource(R.string.archive_empty), AppGlyphs.Archive, message = stringResource(R.string.archive_empty_message))
            }
        } else {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = pageEnd())) {
                keyedItems(rows, key = { it.id }) { session -> ChatRowView(session, shell.currentSessionId == session.id, null, callbacks) }
            }
        }
    }
    RowDialogs(dialog, { dialog = null }, vm::rename, vm::delete)
}
