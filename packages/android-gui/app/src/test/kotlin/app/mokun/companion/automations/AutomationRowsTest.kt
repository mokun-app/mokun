package app.mokun.companion.automations

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutomationRowsTest {
    private fun run(status: String, problem: Boolean = false, reason: String? = null, codes: List<String> = emptyList(), skip: Int? = null, hasChat: Boolean = true, unread: Boolean = false) =
        InboxRun("r", "digest", "Morning digest", status, 1_000.0, 2_000.0, unread, problem, reason, codes, skip, hasChat)

    @Test
    fun `a running or waiting run says so, a quiet finished one says only when`() {
        assertEquals(RunLine.Running, AutomationRows.run(run("running")).line)
        assertEquals(RunLine.Waiting, AutomationRows.run(run("waiting")).line)
        assertEquals(RunLine.Quiet, AutomationRows.run(run("completed")).line)
        assertEquals(2_000L, AutomationRows.run(run("completed")).atMillis)
    }

    @Test
    fun `a problem is worded from the codes the computer sent, else from its text, else as failed`() {
        assertEquals(RunLine.Problem(RunWhy.Codes(listOf("model_unreachable")), null), AutomationRows.run(run("failed", true, codes = listOf("model_unreachable"))).line)
        assertEquals(RunLine.Problem(RunWhy.Codes(listOf("needs_trust")), null), AutomationRows.run(run("blocked", true, reason = "needs_trust:/a/b.md")).line)
        assertEquals(RunLine.Problem(RunWhy.Text("The tool ran out of disk"), null), AutomationRows.run(run("failed", true, reason = "The tool ran out of disk")).line)
        assertEquals(RunLine.Problem(RunWhy.Unsaid, null), AutomationRows.run(run("failed", true)).line)
    }

    @Test
    fun `a code this build does not know is not shown as a code`() {
        val line = AutomationRows.run(run("failed", true, codes = listOf("lane_busy"))).line as RunLine.Problem
        assertEquals(RunWhy.Unsaid, line.why)
        val named = AutomationRows.run(run("failed", true, reason = "lane_busy")).line as RunLine.Problem
        assertEquals(RunWhy.Codes(listOf("lane_busy")), named.why)
    }

    @Test
    fun `skips count only when repeated`() {
        assertEquals(RunLine.Skipped(3), AutomationRows.run(run("skipped", skip = 3, hasChat = false)).line)
        assertEquals(RunLine.Quiet, AutomationRows.run(run("skipped", skip = 1, hasChat = false)).line)
        assertEquals(RunLine.Problem(RunWhy.Unsaid, 4), AutomationRows.run(run("skipped", true, skip = 4, hasChat = false)).line)
    }

    @Test
    fun `an occurrence that never started opens no chat`() {
        assertEquals(false, AutomationRows.run(run("skipped", hasChat = false)).opensChat)
        assertTrue(AutomationRows.run(run("completed")).opensChat)
    }

    private val agent = AgentSummary("digest", "Morning digest", "project", paused = false, nextRunAt = "2026-12-23T07:30:00Z", projectId = "p1", trust = null)

    @Test
    fun `the status says whether an automation is paused and needs trust`() {
        val status = AgentsStatus(agents = listOf(AgentStatusEntry("digest", "Morning digest", "p1", "2026-12-24T08:00:00.500Z", paused = false, needsTrust = true)))
        val row = AutomationRows.agent(agent, status)
        assertTrue(row.needsTrust)
        assertEquals(java.time.Instant.parse("2026-12-24T08:00:00.500Z").toEpochMilli(), row.nextRunMillis)
        val paused = AutomationRows.agent(agent, AgentsStatus(agents = listOf(AgentStatusEntry("digest", "x", "p1", null, true, false))))
        assertTrue(paused.paused)
        assertNull(paused.nextRunMillis)
    }

    @Test
    fun `without a status entry the roster's own facts stand`() {
        val row = AutomationRows.agent(agent.copy(trust = "changed"), AgentsStatus())
        assertTrue(row.needsTrust)
        assertEquals(java.time.Instant.parse("2026-12-23T07:30:00Z").toEpochMilli(), row.nextRunMillis)
        assertTrue(row.canPause)
        assertEquals(false, AutomationRows.agent(agent.copy(source = "claude"), AgentsStatus()).canPause)
    }

    @Test
    fun `two projects may hold an agent of the same name`() {
        val status = AgentsStatus(
            agents = listOf(
                AgentStatusEntry("digest", "a", "p1", null, false, false),
                AgentStatusEntry("digest", "b", "p2", null, true, false),
            ),
        )
        assertEquals(false, AutomationRows.agent(agent, status).paused)
        assertEquals(true, AutomationRows.agent(agent.copy(projectId = "p2"), status).paused)
        // Without a project of its own, an ambiguous handle matches neither.
        assertEquals(false, AutomationRows.agent(agent.copy(projectId = ""), status).paused)
    }

    @Test
    fun `a time that does not read is no next run`() {
        assertNull(AutomationRows.instantOf("tomorrow"))
        assertNull(AutomationRows.instantOf(null))
        assertEquals(java.time.Instant.parse("2026-12-23T06:30:00Z").toEpochMilli(), AutomationRows.instantOf("2026-12-23T07:30:00+01:00"))
    }
}
