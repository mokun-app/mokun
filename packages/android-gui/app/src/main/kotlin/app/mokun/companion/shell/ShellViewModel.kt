package app.mokun.companion.shell

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.client.connection.ConnectionState
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chats.ChatListRepository
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.runningFold
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** Something the shell tells the person after an action of its own, with the way back from it. */
sealed interface ShellNotice {
    /** The open chat was archived from here; Undo restores it and opens it again. */
    data class Archived(val session: SessionSummary) : ShellNotice
}

/**
 * The main screen's target and the drawer's place, and the moves between them. What must survive the
 * process being killed (the target, the drawer page, whether it is open) goes through [SavedStateHandle].
 */
class ShellViewModel(
    private val saved: SavedStateHandle,
    private val chats: ChatListRepository,
    connectionState: StateFlow<ConnectionState>,
    lastSyncedAt: StateFlow<Long?>,
    chatState: StateFlow<CompanionState>,
    /** The chat the connection still shows: leaving with Back ends the screen, not the app, and coming back continues there. */
    resumedChat: String? = null,
) : ViewModel() {
    private val _target = MutableStateFlow(
        ChatTargetCodec.decode(saved[TARGET], ::summaryOf) ?: resumedChat?.let { ChatTarget.Chat(summaryOf(it)) } ?: ChatTarget.Draft(),
    )
    private val _route = MutableStateFlow(DrawerRoute.decode(saved[ROUTE]))
    private val _pendingLeave = MutableStateFlow<ChatTarget?>(null)
    private val _notices = MutableSharedFlow<ShellNotice>(extraBufferCapacity = 1)

    val target: StateFlow<ChatTarget> = _target.asStateFlow()
    val route: StateFlow<DrawerRoute> = _route.asStateFlow()

    /** A move away from an incognito chat that waits for the person's yes. */
    val pendingLeave: StateFlow<ChatTarget?> = _pendingLeave.asStateFlow()
    val notices: SharedFlow<ShellNotice> = _notices.asSharedFlow()

    private val arrivals = Channel<Unit>(Channel.CONFLATED)

    /** Something from outside the app wants the chat in view; it waits here until the screen takes it. */
    val drawerClosings: Flow<Unit> = arrivals.receiveAsFlow()

    val drawerOpen: Boolean get() = saved[OPEN] ?: false

    val banner: StateFlow<ConnectionBanner> = combine(connectionState, lastSyncedAt, ConnectionBanner::of)
        .stateIn(viewModelScope, SharingStarted.Eagerly, ConnectionBanner.None)

    /** The open chat is the incognito one of the runtime's focus; a chat shown from a copy never reads as one. */
    val isIncognito: StateFlow<Boolean> = combine(_target, chatState) { target, state ->
        when (target) {
            is ChatTarget.Draft -> target.incognito
            is ChatTarget.Chat -> state.sessionId == target.session.id && state.incognito == true
        }
    }.stateIn(viewModelScope, SharingStarted.Eagerly, false)

    init {
        viewModelScope.launch {
            chats.sessions.runningFold(chats.sessions.value to chats.sessions.value) { (_, old), new -> old to new }.collect { (old, new) ->
                val open = (_target.value as? ChatTarget.Chat)?.session ?: return@collect
                if (ChatShellPolicy.chatLeftList(open.id, old, new)) return@collect show(ChatTarget.Draft())
                // A chat opened before the list was read (a restore, a notification) takes its row once it is there.
                if (old.none { it.id == open.id }) new.firstOrNull { it.id == open.id }?.let(::fill)
            }
        }
    }

    /** The same chat, told more about; unlike [show] a question the person has not answered stays. */
    private fun fill(row: SessionSummary) {
        val next = ChatTarget.Chat(row)
        _target.value = next
        saved[TARGET] = ChatTargetCodec.encode(next)
    }

    private fun summaryOf(id: String): SessionSummary = chats.sessions.value.firstOrNull { it.id == id } ?: SessionSummary(id = id)

    fun setDrawerOpen(open: Boolean) {
        saved[OPEN] = open
    }

    fun setRoute(route: DrawerRoute) {
        _route.value = route
        saved[ROUTE] = DrawerRoute.encode(route)
    }

    /** Shows [next] at once. */
    fun show(next: ChatTarget) {
        _target.value = next
        saved[TARGET] = ChatTargetCodec.encode(next)
        _pendingLeave.value = null
    }

    /** Every move away from the open chat goes through here, so an incognito chat is never dropped unasked. */
    fun go(next: ChatTarget) {
        if (ChatShellPolicy.asksBeforeLeaving(_target.value, next, isIncognito.value && _target.value is ChatTarget.Chat)) {
            _pendingLeave.value = next
        } else {
            show(next)
        }
    }

    fun openChat(session: SessionSummary) = go(ChatTarget.Chat(session))

    /** Like [go] for a tapped notification or a share: it must not land behind an open drawer. */
    fun arriveAt(next: ChatTarget) {
        arrivals.trySend(Unit)
        go(next)
    }

    /** On a draft, "New chat" keeps what was typed and only moves its project. */
    fun newChat(project: DraftProject?) {
        val current = _target.value
        if (current is ChatTarget.Draft) show(current.copy(project = project, code = null, incognito = false)) else go(ChatTarget.Draft(project = project))
    }

    fun newCodeChat(repo: CodeRepo) = go(ChatTarget.Draft(code = repo))

    /** The draft's first send created this chat: it replaces the draft. */
    fun adopt(session: SessionSummary) = show(ChatTarget.Chat(session))

    fun setDraftIncognito(on: Boolean) {
        val draft = _target.value as? ChatTarget.Draft ?: return
        show(draft.copy(incognito = on, project = if (on) null else draft.project, code = null))
    }

    /** The pill's tap: a draft just turns incognito off, a chat that exists asks first. */
    fun leaveIncognito() {
        when (val current = _target.value) {
            is ChatTarget.Draft -> setDraftIncognito(false)
            is ChatTarget.Chat -> _pendingLeave.value = ChatTarget.Draft()
        }
    }

    fun cancelLeave() {
        _pendingLeave.value = null
    }

    /** Leaving deletes the incognito chat on the computer. */
    fun confirmLeave() {
        val next = _pendingLeave.value ?: return
        val id = (_target.value as? ChatTarget.Chat)?.session?.id
        show(next)
        if (id != null) viewModelScope.launch { chats.delete(id) }
    }

    /** Archives the open chat from the header; the shell offers Undo. */
    fun archiveOpenChat() {
        val session = (_target.value as? ChatTarget.Chat)?.session ?: return
        viewModelScope.launch {
            chats.setArchived(session.id, true)
            _notices.emit(ShellNotice.Archived(session))
        }
    }

    fun undoArchive(session: SessionSummary) {
        viewModelScope.launch {
            chats.setArchived(session.id, false)
            show(ChatTarget.Chat(session))
        }
    }

    fun renameOpenChat(title: String) {
        val session = (_target.value as? ChatTarget.Chat)?.session ?: return
        viewModelScope.launch { chats.rename(session.id, title) }
    }

    private companion object {
        const val TARGET = "target"
        const val ROUTE = "route"
        const val OPEN = "drawerOpen"
    }
}
