package app.mokun.companion.chat.composer

import androidx.compose.runtime.Immutable
import app.mokun.client.api.CompanionActions
import app.mokun.client.connection.ConnectionState
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.HostKind
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.shell.ChatTarget
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Where a draft chat starts; the first send creates the chat there. */
@Immutable
internal data class DraftSpec(
    val incognito: Boolean = false,
    val project: ProjectRef? = null,
    /** The repo of a code draft: the chat is created on that repo's own runtime. */
    val repoId: String? = null,
)

@Immutable
internal data class ProjectRef(val id: String, val name: String, val icon: String? = null, val color: String? = null)

/**
 * What the composer and the asks of one chat or draft need of the connection, and nothing else: the
 * calls, the runtime's state and whether the computer answers. The screens' models run against it, the
 * app builds it from a [ChatHandle].
 */
internal class ChatLink(
    /** Stable while the same chat stays on screen: the key of the draft saved for it. */
    val chatKey: String,
    val hostId: String,
    /** The chat's id on the computer; null on a draft whose first send has not created it yet. */
    val sessionId: String?,
    draft: DraftSpec?,
    projectId: String,
    projectName: String?,
    workspaceRoot: String?,
    val isCode: Boolean,
    val actions: CompanionActions,
    val state: StateFlow<CompanionState>,
    val connection: StateFlow<ConnectionState>,
    val hostKind: StateFlow<HostKind>,
    /** Tells the connection which chat is on screen (the envelope names it for scoped calls). */
    val display: (String) -> Unit = {},
    /** Reads the computer's state anew and gives it back: what an answer changed, without waiting for the stream. */
    val refresh: suspend () -> CompanionState = { state.value },
    /** Has the computer's state stream follow the chat on screen again, when another client moved it away. */
    val focus: suspend () -> Unit = {},
    /** The chat cannot run now because its folder is not there on the computer. */
    val folderAway: () -> Boolean = { false },
) {
    /** A draft's choices (incognito, project) change while it stays on screen; [retarget] takes them over. */
    var draft: DraftSpec? = draft
        private set
    var projectId: String = projectId
        private set
    var projectName: String? = projectName
        private set
    var workspaceRoot: String? = workspaceRoot
        private set

    val isConnected: Boolean get() = connection.value is ConnectionState.Connected

    val calls: HostCalls = HostCalls(actions)

    /** Takes the choices of [next], a later look at the same draft; false when nothing changed or this is no draft. */
    fun retarget(next: ChatLink): Boolean {
        if (draft == null || next.draft == null || next.draft == draft) return false
        draft = next.draft
        projectId = next.projectId
        projectName = next.projectName
        workspaceRoot = next.workspaceRoot
        return true
    }

    /** The runtime's run state while it belongs to this chat: it follows whichever chat the computer has open. */
    fun runState(state: CompanionState): CompanionState? = state.takeIf { sessionId != null && it.sessionId == sessionId }

    fun incognito(state: CompanionState): Boolean = draft?.incognito ?: (runState(state)?.incognito == true)

    /** The same chat once the first send created it. */
    fun created(session: SessionSummary): ChatLink = ChatLink(
        chatKey, hostId, session.id, null, projectId, projectName, workspaceRoot, isCode, actions, state, connection, hostKind, display, refresh, focus, folderAway,
    )

    companion object {
        fun of(chat: ChatHandle): ChatLink {
            val connection = chat.connection
            val target = chat.target
            val session = (target as? ChatTarget.Chat)?.session
            val draft = target as? ChatTarget.Draft
            return ChatLink(
                chatKey = target.viewId,
                hostId = chat.hostHandle.host.id,
                sessionId = session?.id,
                draft = draft?.let { DraftSpec(it.incognito, it.project?.let { p -> ProjectRef(p.id, p.name, p.icon, p.color) }, it.code?.projectId) },
                projectId = session?.projectId ?: draft?.project?.id ?: draft?.code?.projectId ?: SessionSummary.GENERIC_PROJECT_ID,
                projectName = session?.projectName ?: draft?.project?.name ?: draft?.code?.name,
                workspaceRoot = session?.workspaceRoot ?: draft?.project?.workspaceRoot,
                isCode = target.repo != null,
                actions = connection.actions,
                state = connection.store.state,
                connection = connection.state,
                hostKind = connection.hostKind,
                display = { connection.displayedChat = it },
                refresh = {
                    connection.refreshState()
                    connection.store.current()
                },
                focus = connection::refocus,
                folderAway = { chat.hostHandle.chats.sessions.value.any { it.id == session?.id && it.unavailable } },
            )
        }

        /** A link over fixed flows, for the models' tests and previews. */
        fun fixed(
            actions: CompanionActions,
            state: StateFlow<CompanionState> = MutableStateFlow(CompanionState()),
            connection: StateFlow<ConnectionState> = MutableStateFlow(ConnectionState.Connected),
            sessionId: String? = "chat-1",
            draft: DraftSpec? = null,
            chatKey: String = sessionId ?: "draft-1",
            hostId: String = "host-1",
            refresh: suspend () -> CompanionState = { state.value },
            focus: suspend () -> Unit = {},
            folderAway: () -> Boolean = { false },
        ): ChatLink = ChatLink(
            chatKey, hostId, sessionId, draft, SessionSummary.GENERIC_PROJECT_ID, null, null, false, actions, state, connection,
            MutableStateFlow(HostKind.Mac), refresh = refresh, focus = focus, folderAway = folderAway,
        )
    }
}
