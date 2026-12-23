package app.mokun.companion.seam

import androidx.compose.runtime.Immutable
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.store.SavedHost
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.browser.BrowserTarget
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.graph.HostKeeping
import app.mokun.companion.graph.SessionLife
import app.mokun.companion.navigation.ShellPage
import app.mokun.companion.shell.ChatTarget
import app.mokun.companion.shell.CodeRepo
import app.mokun.companion.shell.DraftProject
import app.mokun.kit.outbox.OutboxQueue

/** The computer on screen and what the screens read of it: its chat-surface connection and its chat list. */
@Immutable
class HostHandle(
    val host: SavedHost,
    val connection: CompanionConnection,
    val chats: ChatListRepository,
    /** The connection of a repo's code runtime, made on first use and kept while the computer is on screen. */
    val codeSurface: (projectId: String) -> CompanionConnection,
    /** What the phone keeps of this computer; null where nothing is kept (tests, previews). */
    val keeping: HostKeeping? = null,
    /** Ends with the session these parts belong to. */
    val life: SessionLife = SessionLife(),
)

/** One chat or draft on the main screen: the computer plus the target. A code target reads on [surface]. */
@Immutable
class ChatHandle(val hostHandle: HostHandle, val target: ChatTarget) {
    val connection: CompanionConnection
        get() = target.repo?.let { hostHandle.codeSurface(it.projectId) } ?: hostHandle.connection

    /** Where this chat's waiting messages go out: the chat surface, or its repo's. */
    val outboxSurface: String get() = target.repo?.projectId ?: OutboxQueue.CHAT
}

/** What the screens inside the shell can ask of it. Navigation lives behind this; a screen never reaches the stack. */
interface ShellActions {
    /** The browser of the chat on screen, over it; [target] is where it goes. */
    fun showBrowser(target: BrowserTarget = BrowserTarget()) = Unit

    /** The chat on the main screen, null on a draft. */
    val currentSessionId: String?

    fun openDrawer()

    fun openChat(session: SessionSummary)

    /** A new draft; [project] is where it starts (null: no project). */
    fun newChat(project: DraftProject? = null)

    /** A new draft in a repo's code runtime. */
    fun newCodeChat(repo: CodeRepo)

    /** The draft's first send created this chat: it replaces the draft. */
    fun adopt(session: SessionSummary)

    /** Opens one of the pages over the main screen (at most one at a time). */
    fun present(page: ShellPage)

    fun setDraftIncognito(on: Boolean)

    /** Leaves the open incognito chat for a new draft; the shell asks first. */
    fun leaveChat()

    /** The saved computers, and the flow that pairs another. */
    fun openComputers()

    fun addComputer()
}
