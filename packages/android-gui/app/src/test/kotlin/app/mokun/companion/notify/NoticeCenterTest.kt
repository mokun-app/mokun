package app.mokun.companion.notify

import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.Wire
import app.mokun.companion.offline.OfflineCopies
import app.mokun.kit.contracts.NotificationLevels.Level
import app.mokun.kit.notify.InboxRun
import app.mokun.kit.notify.Notice
import app.mokun.kit.notify.NoticeKind
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject

private class RecordingSink : NoticeSink {
    val posted = mutableListOf<Pair<Notice, Boolean>>()
    val cancelled = mutableListOf<String>()

    override fun post(notice: Notice, hidden: Boolean) {
        posted += notice to hidden
    }

    override fun cancel(ids: Collection<String>) {
        cancelled += ids
    }

    val kinds get() = posted.map { it.first.kind }
}

@OptIn(ExperimentalCoroutinesApi::class)
class NoticeCenterTest {
    private val dir: File = createTempDirectory("notice-center").toFile()

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private fun held(
        activity: String,
        sessionId: String? = null,
        incognito: Boolean = false,
        agents: String = "null",
    ): CompanionState = CompanionState.of(
        Wire.json.parseToJsonElement(
            """{"sessionId":${sessionId?.let { "\"$it\"" } ?: "null"},"incognito":$incognito,"sessionActivity":{$activity},"agentsStatus":$agents}""",
        ) as JsonObject,
    )

    private fun chat(id: String, body: String) = "\"$id\":{$body}"

    private class Rig(val center: NoticeCenter, val sink: RecordingSink, val memory: NotifyMemory, var active: Boolean, var displayed: String?, var inbox: List<InboxRun>?)

    private fun TestScope.rig(level: Level = Level.ALL, active: Boolean = false, displayed: String? = null, inbox: List<InboxRun>? = emptyList()): Rig {
        val files = app.mokun.companion.offline.OfflineFiles(File(dir, "n"))
        val memory = NotifyMemory(files, Dispatchers.Unconfined)
        val sink = RecordingSink()
        lateinit var rig: Rig
        val facts = NoticeFacts(
            level = { level },
            appIsActive = { rig.active },
            displayedChat = { rig.displayed },
            titleOf = { id -> "Chat $id" },
            automationChats = { emptySet() },
            inbox = { rig.inbox },
            now = { 1_000_000_000_000L },
        )
        rig = Rig(NoticeCenter(sink, memory, facts, this), sink, memory, active, displayed, inbox)
        return rig
    }

    @Test
    fun `a run that ends in the background posts one result notice for its chat`() = runTest {
        val r = rig()
        r.center.observe(held(chat("a", """"generating":true,"phase":"streaming"""")))
        r.center.observe(held(chat("a", """"generating":false,"phase":"idle","outcome":"completed"""")))
        assertEquals(listOf(NoticeKind.RUN_DONE), r.sink.kinds)
        assertEquals("a", r.sink.posted.single().first.sessionId)
    }

    @Test
    fun `an ask is posted once and withdrawn when it is answered`() = runTest {
        val r = rig()
        r.center.observe(held(chat("a", """"phase":"idle"""")))
        r.center.observe(held(chat("a", """"pendingPermission":true""")))
        r.center.observe(held(chat("a", """"pendingPermission":true,"phase":"idle"""")))
        assertEquals(listOf(NoticeKind.APPROVAL), r.sink.kinds)
        r.center.observe(held(chat("a", """"pendingPermission":false""")))
        assertTrue(r.sink.cancelled.any { it.contains("permission") })
    }

    @Test
    fun `an incognito chat is posted hidden and another chat is not`() = runTest {
        val r = rig()
        r.center.observe(held(chat("a", """"phase":"idle"""") + "," + chat("b", """"phase":"idle"""")))
        r.center.observe(held(chat("a", """"pendingUserInput":true""") + "," + chat("b", """"pendingUserInput":true"""), sessionId = "a", incognito = true))
        val flags = r.sink.posted.associate { it.first.sessionId to it.second }
        assertEquals(mapOf<String?, Boolean>("a" to true, "b" to false), flags)
    }

    @Test
    fun `nothing is posted for the chat on screen while the app is active`() = runTest {
        val r = rig(active = true, displayed = "a")
        r.center.observe(held(chat("a", """"generating":true""")))
        r.center.observe(held(chat("a", """"outcome":"completed"""")))
        assertEquals(emptyList(), r.sink.kinds)
    }

    @Test
    fun `a run that ended while the connection was down is announced at the next connect`() = runTest {
        val r = rig()
        r.center.observe(held(chat("a", """"generating":true""")))
        // the process dies; a new center reads what was running from the disk
        val again = rig()
        again.center.observe(held(chat("a", """"generating":false,"outcome":"completed"""")))
        assertEquals(listOf(NoticeKind.RUN_DONE), again.sink.kinds)
    }

    @Test
    fun `the level off posts nothing`() = runTest {
        val r = rig(level = Level.OFF)
        r.center.observe(held(chat("a", """"generating":true""")))
        r.center.observe(held(chat("a", """"outcome":"failed","error":"boom"""")))
        assertEquals(emptyList(), r.sink.kinds)
    }

    @Test
    fun `an automation run is announced once and the first look at the inbox is only a baseline`() = runTest {
        val old = InboxRun("auto-0", "daily", "Daily", "completed", 999_999_000_000.0, null, null, false, null, true)
        val fresh = InboxRun("auto-1", "daily", "Daily", "completed", 999_999_999_000.0, null, null, false, null, true)
        val r = rig(inbox = listOf(old))
        val unread = { n: Int -> held(chat("a", """"phase":"idle""""), agents = """{"unreadCount":$n}""") }
        r.center.observe(unread(1))
        testScheduler.advanceUntilIdle()
        assertEquals(emptyList(), r.sink.kinds)
        r.inbox = listOf(old, fresh)
        r.center.observe(unread(2))
        testScheduler.advanceUntilIdle()
        assertEquals(listOf(NoticeKind.AUTOMATION_DONE), r.sink.kinds)
        r.center.observe(unread(3))
        testScheduler.advanceUntilIdle()
        assertEquals(1, r.sink.posted.size)
    }
}
