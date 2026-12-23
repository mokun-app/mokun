package app.mokun.companion.shell

import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.RetryCause
import app.mokun.client.connection.StopReason
import app.mokun.client.wire.SessionSummary
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ShellPolicyTest {
    private fun chat(id: String, archived: Boolean = false) = SessionSummary(id = id, archivedAt = if (archived) 1.0 else null)

    @Test
    fun `the target survives the process being killed`() {
        val draft = ChatTarget.Draft(id = "d1", project = DraftProject("p", "Plan"), incognito = false, code = null)
        assertEquals(draft, ChatTargetCodec.decode(ChatTargetCodec.encode(draft)) { chat(it) })
        val code = ChatTarget.Draft(id = "d2", code = CodeRepo("r", "repo"))
        assertEquals(code, ChatTargetCodec.decode(ChatTargetCodec.encode(code)) { chat(it) })
        val open = ChatTarget.Chat(chat("c1"))
        assertEquals("c1", (ChatTargetCodec.decode(ChatTargetCodec.encode(open)) { chat(it) } as ChatTarget.Chat).session.id)
        assertNull(ChatTargetCodec.decode("not json") { chat(it) })
    }

    @Test
    fun `a restored code chat knows its repo before the list is read`() {
        val open = ChatTarget.Chat(SessionSummary(id = "c9", kind = SessionSummary.CODE_KIND, projectId = "repo-1", projectName = "Garden"))
        val restored = ChatTargetCodec.decode(ChatTargetCodec.encode(open)) { SessionSummary(id = it) } as ChatTarget.Chat
        assertEquals(CodeRepo("repo-1", "Garden"), restored.repo)
    }

    @Test
    fun `the open chat falling out of the list sends the screen back to a new draft`() {
        assertTrue(ChatShellPolicy.chatLeftList("a", listOf(chat("a")), emptyList()))
        assertTrue(ChatShellPolicy.chatLeftList("a", listOf(chat("a")), listOf(chat("a", archived = true))))
        assertFalse(ChatShellPolicy.chatLeftList("a", listOf(chat("a")), listOf(chat("a"), chat("b"))))
        assertFalse(ChatShellPolicy.chatLeftList("a", emptyList(), emptyList()))
    }

    @Test
    fun `leaving an incognito chat asks, staying on it does not`() {
        val open = ChatTarget.Chat(chat("a"))
        assertTrue(ChatShellPolicy.asksBeforeLeaving(open, ChatTarget.Draft(), currentIsIncognito = true))
        assertFalse(ChatShellPolicy.asksBeforeLeaving(open, open, currentIsIncognito = true))
        assertFalse(ChatShellPolicy.asksBeforeLeaving(open, ChatTarget.Draft(), currentIsIncognito = false))
    }

    @Test
    fun `a stop that only an action ends keeps the whole screen until the computer was seen`() {
        assertTrue(HomeShellPolicy.showsShell(hasConnected = true, connected = false, stopped = true, holdsKept = false))
        assertFalse(HomeShellPolicy.showsShell(hasConnected = false, connected = false, stopped = true, holdsKept = true))
        assertTrue(HomeShellPolicy.showsShell(hasConnected = false, connected = false, stopped = false, holdsKept = true))
        assertFalse(HomeShellPolicy.showsShell(hasConnected = false, connected = false, stopped = false, holdsKept = false))
    }

    @Test
    fun `the banner says it once and in the right register`() {
        assertEquals(ConnectionBanner.None, ConnectionBanner.of(ConnectionState.Connected, 5))
        assertEquals(ConnectionBanner.Connecting, ConnectionBanner.of(ConnectionState.Connecting(0), 5))
        assertEquals(ConnectionBanner.Unreachable(5), ConnectionBanner.of(ConnectionState.Connecting(2, RetryCause.Unreachable), 5))
        assertEquals(ConnectionBanner.Stopped(StopReason.PinMismatch, null), ConnectionBanner.of(ConnectionState.Stopped(StopReason.PinMismatch), null))
    }

    @Test
    fun `every stop reason has words and one next step`() {
        listOf(StopReason.NeedsPairing, StopReason.TokenRevoked, StopReason.TokenLost, StopReason.PinMismatch, StopReason.LocalNetworkDenied, StopReason.SurfaceForbidden)
            .forEach { assertTrue(StopCopies.of(it).actionRes != null) }
        assertEquals(StopAction.OpenSettings, StopCopies.of(StopReason.LocalNetworkDenied).action)
        assertEquals(StopAction.PairAgain, StopCopies.of(StopReason.PinMismatch).action)
    }

    @Test
    fun `the drawer route steps up one page and survives encoding`() {
        assertEquals(DrawerRoute.Projects, DrawerRoute.Project("p").parent)
        assertEquals(DrawerRoute.Code, DrawerRoute.CodeProject("r").parent)
        assertEquals(DrawerRoute.Root, DrawerRoute.Code.parent)
        listOf(DrawerRoute.Root, DrawerRoute.Projects, DrawerRoute.ArchivedProjects, DrawerRoute.Code, DrawerRoute.Project("p"), DrawerRoute.CodeProject("r"))
            .forEach { assertEquals(it, DrawerRoute.decode(DrawerRoute.encode(it))) }
    }
}
