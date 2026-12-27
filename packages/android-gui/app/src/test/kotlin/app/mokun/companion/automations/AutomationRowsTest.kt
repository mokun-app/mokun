package app.mokun.companion.automations

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutomationRowsTest {
    private fun run(status: String, problem: Boolean = false, reasonText: String? = null, unworded: Boolean = false, skip: Int? = null, hasChat: Boolean = true, unread: Boolean = false) =
        InboxRun("r", "digest", "Morning digest", status, 1_000.0, 2_000.0, unread, problem, reasonText, unworded, skip, hasChat)

    /** `contracts/agent-preflight-codes.json`: every code listed there is one the phone decides something from. */
    @Test
    fun `the phone decides something from every listed preflight code`() {
        val root = generateSequence(File("").absoluteFile) { it.parentFile }.first { File(it, "contracts").isDirectory }
        val contract = Json.parseToJsonElement(File(root, "contracts/agent-preflight-codes.json").readText()).jsonObject
        val codes = (contract.getValue("codes") as JsonArray).map { (it as JsonPrimitive).content }
        assertTrue(codes.isNotEmpty())
        for (code in codes) {
            val entry = AgentStatusEntry.of(obj("""{"name":"digest","diagnostics":[{"code":"$code"}]}"""))!!
            when (code) {
                "needs_trust" -> assertTrue(entry.needsTrust)
                else -> error("the phone has no behaviour for $code")
            }
        }
    }

    @Test
    fun `a running or waiting run says so, a quiet finished one says only when`() {
        assertEquals(RunLine.Running, AutomationRows.run(run("running")).line)
        assertEquals(RunLine.Waiting, AutomationRows.run(run("waiting")).line)
        assertEquals(RunLine.Quiet, AutomationRows.run(run("completed")).line)
        assertEquals(2_000L, AutomationRows.run(run("completed")).atMillis)
    }

    @Test
    fun `a problem shows the computer's sentence, else the generic one for bare codes, else failed`() {
        assertEquals(RunLine.Problem(RunWhy.Text("The model cannot be reached."), null), AutomationRows.run(run("failed", true, reasonText = "The model cannot be reached.")).line)
        assertEquals(RunLine.Problem(RunWhy.Unworded, null), AutomationRows.run(run("blocked", true, unworded = true)).line)
        assertEquals(RunLine.Problem(RunWhy.Unsaid, null), AutomationRows.run(run("failed", true)).line)
    }

    @Test
    fun `an inbox row reads the sentence, and codes alone are never text`() {
        val worded = InboxRun.of(obj("""{"sessionId":"r","status":"failed","reasonText":"The folder is gone.","reasonCodes":["folder_missing"]}"""))!!
        assertEquals("The folder is gone.", worded.reasonText)
        assertEquals(false, worded.unworded)
        val older = InboxRun.of(obj("""{"sessionId":"r","status":"failed","reason":"folder_missing:/x","reasonCodes":["folder_missing"]}"""))!!
        assertNull(older.reasonText)
        assertTrue(older.unworded)
    }

    @Test
    fun `the roster row shows the runtime's status and its tone, and none without a label`() {
        val read = AgentSummary.of(obj("""{"name":"digest","status":"needs_fix","statusLabel":"Needs a fix"}"""))!!
        assertEquals(RowStatus("needs_fix", "Needs a fix"), AutomationRows.agent(read, AgentsStatus()).status)
        assertEquals(RowStatus.Tone.Attention, RowStatus("needs_fix", "x").tone)
        assertEquals(RowStatus.Tone.Danger, RowStatus("failed", "x").tone)
        assertEquals(RowStatus.Tone.Neutral, RowStatus("something_new", "x").tone)
        assertNull(AutomationRows.agent(read.copy(statusLabel = ""), AgentsStatus()).status)
        assertNull(AutomationRows.agent(agent, AgentsStatus()).status)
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
