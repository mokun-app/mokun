package app.mokun.kit.notify

import app.mokun.kit.contracts.NotificationLevels.Level
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class NoticePlannerTest {
    private val away = Moment(Level.ALL, appIsActive = false, displayedSessionId = null)
    private val titles = mapOf("s1" to "Trip plan", "s2" to "Budget")

    private fun plan(prev: Snapshot, next: Snapshot, moment: Moment = away, automation: Set<String> = emptySet()) =
        NoticePlanner.plan(prev, next, automation, moment) { titles[it] }

    private fun running(id: String = "s1") = Snapshot(mapOf(id to ChatRow(generating = true, phase = "running")))

    @Test
    fun anApprovalPostsOnceAndIsWithdrawnWhenAnswered() {
        val asked = Snapshot(mapOf("s1" to ChatRow(generating = true, pendingPermission = true)))
        val posted = plan(running(), asked)
        assertEquals(listOf(Notice("chat.s1.permission", NoticeKind.APPROVAL, "Trip plan", null, "s1")), posted.post)
        assertEquals(emptyList(), plan(asked, asked).post)
        val answered = plan(asked, running())
        assertEquals(listOf("chat.s1.permission"), answered.clear)
        assertEquals(emptyList(), answered.post)
    }

    @Test
    fun aQuestionHasItsOwnStableId() {
        val asked = Snapshot(mapOf("s2" to ChatRow(generating = true, pendingUserInput = true)))
        val posted = plan(running("s2"), asked).post.single()
        assertEquals(NoticeKind.QUESTION, posted.kind)
        assertEquals("chat.s2.input", posted.id)
        assertEquals("Budget", posted.chatTitle)
    }

    @Test
    fun nothingForTheChatOnScreen() {
        val asked = Snapshot(mapOf("s1" to ChatRow(generating = true, pendingPermission = true)))
        val front = Moment(Level.ALL, appIsActive = true, displayedSessionId = "s1")
        assertEquals(emptyList(), plan(running(), asked, front).post)
        assertEquals(1, plan(running("s2").let { Snapshot(it.chats + running().chats) }, asked, front.copy(displayedSessionId = "s2")).post.size)
    }

    @Test
    fun aRunEndsInOneOfThreeWordsAndCancelIsSilent() {
        fun end(row: ChatRow?) = plan(running(), Snapshot(if (row == null) emptyMap() else mapOf("s1" to row))).post
        assertEquals(NoticeKind.RUN_DONE, end(ChatRow(outcome = "completed")).single().kind)
        assertEquals(NoticeKind.RUN_DONE, end(null).single().kind)
        assertEquals(NoticeKind.RUN_BLOCKED, end(ChatRow(outcome = "blocked")).single().kind)
        val failed = end(ChatRow(outcome = "failed", error = "disk full")).single()
        assertEquals(NoticeKind.RUN_FAILED, failed.kind)
        assertEquals("disk full", failed.detail)
        assertEquals(emptyList(), end(ChatRow(outcome = "cancelled")))
    }

    @Test
    fun theLevelFiltersWhatPosts() {
        val done = Snapshot(mapOf("s1" to ChatRow(outcome = "completed")))
        assertEquals(emptyList(), plan(running(), done, away.copy(level = Level.IMPORTANT)).post)
        assertEquals(emptyList(), plan(running(), done, away.copy(level = Level.OFF)).post)
        val failed = Snapshot(mapOf("s1" to ChatRow(outcome = "failed")))
        assertEquals(1, plan(running(), failed, away.copy(level = Level.IMPORTANT)).post.size)
    }

    @Test
    fun anAutomationWaitingPostsOnceAndClearsWhenGone() {
        val waiting = Snapshot(waiting = listOf(Waiting("r1", "Daily digest", "Permission")))
        val posted = plan(Snapshot(), waiting).post.single()
        assertEquals(NoticeKind.AUTOMATION_WAITING, posted.kind)
        assertEquals("agent.waiting.r1", posted.id)
        assertEquals("Permission", posted.detail)
        assertEquals(emptyList(), plan(waiting, waiting).post)
        assertEquals(listOf("agent.waiting.r1"), plan(waiting, Snapshot()).clear)
    }

    @Test
    fun anAutomationChatNeverAlsoPostsAsAChat() {
        val asked = Snapshot(mapOf("r1" to ChatRow(pendingPermission = true)), waiting = emptyList())
        assertEquals(emptyList(), plan(Snapshot(), asked, automation = setOf("r1")).post)
    }

    @Test
    fun longTextIsCutAt180WithAnEllipsis() {
        val long = "x".repeat(300)
        val cut = NoticePlanner.truncate(long)!!
        assertEquals(180, cut.codePointCount(0, cut.length))
        assertTrue(cut.endsWith("…"))
        assertEquals("x".repeat(180), NoticePlanner.truncate("x".repeat(180)))
        assertEquals(null, NoticePlanner.truncate("   "))
        val emoji = NoticePlanner.truncate("👩‍👩‍👧‍👦".repeat(200))!!
        assertTrue(emoji.endsWith("👩‍👩‍👧‍👦…"))
    }

    private fun run(
        id: String, status: String, ended: Double? = 1_000.0, quiet: Boolean = false, mode: String? = null, chat: Boolean = true,
        notifies: Boolean? = null,
    ) = InboxRun(id, "digest", "Digest $id", status, ended, "no network", notifies, quiet, mode, chat)

    @Test
    fun theRunRowsVerdictDecidesWhetherItsEndIsNews() {
        val runs = listOf(
            run("silentFailure", "failed", notifies = false),
            run("silentBlock", "blocked", notifies = false),
            run("neverButNews", "completed", mode = "never", notifies = true),
            run("failure", "failed", notifies = true),
            run("silentDone", "completed", notifies = false),
        )
        val notices = NoticePlanner.automationNotices(runs, emptySet(), since = 500.0, moment = away)
        assertEquals(listOf("run.neverButNews", "run.failure"), notices.map { it.id })
        assertEquals(listOf(NoticeKind.AUTOMATION_DONE, NoticeKind.AUTOMATION_FAILED), notices.map { it.kind })
    }

    @Test
    fun automationResultsFollowTheirModeAndTheWindow() {
        val runs = listOf(
            run("a", "completed"),
            run("b", "completed", mode = "never"),
            run("c", "failed"),
            run("d", "completed", quiet = true),
            run("e", "completed", ended = 10.0),
            run("f", "running", ended = null),
            run("g", "blocked", chat = false),
            run("h", "completed"),
        )
        val notices = NoticePlanner.automationNotices(runs, notified = setOf("h"), since = 500.0, moment = away)
        assertEquals(listOf("run.a", "run.c", "run.g"), notices.map { it.id })
        assertEquals(NoticeKind.AUTOMATION_DONE, notices[0].kind)
        assertEquals("no network", notices[1].detail)
        assertEquals(null, notices[2].sessionId)
    }

    @Test
    fun rememberedIdsAreBoundedAndKeepTheNewest() {
        val kept = (1..199).map { "k$it" }
        val all = NoticePlanner.remember(kept, listOf("k5", "n1", "n2", "n3"))
        assertEquals(200, all.size)
        assertEquals(listOf("n1", "n2", "n3"), all.takeLast(3))
        assertEquals("k3", all.first())
    }

    @Test
    fun theServiceRunsOnlyWhileARunWorksAndTheAppIsVisibleAtStart() {
        fun f(running: Int, visible: Boolean, service: Boolean, enabled: Boolean = true, ended: Boolean = false) =
            RunNotice.decide(RunNotice.Facts(enabled, running, visible, service, ended))
        assertEquals(RunNotice.ServiceAction.Start, f(1, visible = true, service = false))
        assertEquals(RunNotice.ServiceAction.Keep, f(1, visible = false, service = false))
        assertEquals(RunNotice.ServiceAction.Keep, f(1, visible = false, service = true))
        assertEquals(RunNotice.ServiceAction.Stop, f(0, visible = false, service = true))
        assertEquals(RunNotice.ServiceAction.Stop, f(2, visible = true, service = true, enabled = false))
        assertEquals(RunNotice.ServiceAction.Keep, f(1, visible = true, service = false, ended = true))
        assertEquals(RunNotice.ServiceAction.Keep, f(0, visible = true, service = false))
    }

    @Test
    fun progressComesFromTheCurrentPlanOrIsUnknown() {
        assertEquals(null, RunNotice.progress(emptyList()))
        val steps = listOf(
            RunNotice.Step("completed", true), RunNotice.Step("cancelled", true),
            RunNotice.Step("in_progress", true), RunNotice.Step("pending", true), RunNotice.Step("completed", false),
        )
        assertEquals(RunNotice.Progress(2, 4), RunNotice.progress(steps))
        assertEquals(null, RunNotice.progress(listOf(RunNotice.Step("completed", false))))
    }
}
