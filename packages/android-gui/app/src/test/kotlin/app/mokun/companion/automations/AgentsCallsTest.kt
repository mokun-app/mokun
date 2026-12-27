package app.mokun.companion.automations

import app.mokun.companion.projects.blocking
import app.mokun.testing.GatewayReply
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

class AgentsCallsTest {
    private val digest = AgentSummary("digest", "Morning digest", "project", false, null, "p1", null)
    private val waiting = AgentWaiting("run-1", "digest", "Morning digest", "p1", "Bash", "Run a command", null, "call-9", null)

    @Test
    fun `the roster is asked for without a project filter and read from the reply`() = blocking {
        AutomationsRig().use { rig ->
            rig.gateway.onAction("listAgents") {
                GatewayReply.Ok(obj("""{"success":true,"agents":[{"name":"digest","title":"Morning digest","source":"project","projectId":"p1","paused":true},{"nope":1}]}"""))
            }
            val agents = rig.calls.agents()
            assertEquals(listOf("digest"), agents?.map { it.name })
            assertEquals(true, agents?.single()?.paused)
            assertEquals("{}", rig.gateway.actionsNamed("listAgents").single().params.toString())
        }
    }

    @Test
    fun `a roster the computer did not accept is no roster, not an empty one`() = blocking {
        AutomationsRig().use { rig ->
            rig.gateway.onAction("listAgents") { GatewayReply.Ok(obj("""{"success":false,"error":"x"}""")) }
            assertNull(rig.calls.agents())
            rig.gateway.onAction("listAgentInbox") { GatewayReply.Error(403, 403, "no") }
            assertNull(rig.calls.inbox(InboxFilter.All))
        }
    }

    @Test
    fun `the inbox is asked for by filter and its rows mark bare codes`() = blocking {
        AutomationsRig().use { rig ->
            rig.gateway.onAction("listAgentInbox") {
                GatewayReply.Ok(obj("""{"success":true,"runs":[{"sessionId":"r1","agent":"digest","status":"failed","problem":true,"reasonCodes":["needs_trust","x"],"startedAt":5}]}"""))
            }
            val runs = rig.calls.inbox(InboxFilter.Problems)
            assertEquals(true, runs?.single()?.unworded)
            val params = rig.gateway.actionsNamed("listAgentInbox").single().params
            assertEquals("problems", (params["filter"] as JsonPrimitive).content)
            assertEquals(50, (params["limit"] as JsonPrimitive).content.toInt())
        }
    }

    @Test
    fun `Run now returns the new chat and reads the state again`() = blocking {
        AutomationsRig().use { rig ->
            rig.gateway.onAction("runAgent") { GatewayReply.Ok(obj("""{"success":true,"sessionId":"run-42"}""")) }
            assertEquals(AgentsCalls.Result.Done("run-42"), rig.calls.run(digest, null))
            assertEquals("digest", (rig.gateway.actionsNamed("runAgent").single().params["name"] as JsonPrimitive).content)
            assertEquals("p1", (rig.gateway.actionsNamed("runAgent").single().params["projectId"] as JsonPrimitive).content)
            assertEquals(1, rig.refreshes)
        }
    }

    @Test
    fun `a project the roster did not name is taken from the status entry`() = blocking {
        AutomationsRig().use { rig ->
            rig.calls.run(digest.copy(projectId = ""), "p7")
            assertEquals("p7", (rig.gateway.actionsNamed("runAgent").single().params["projectId"] as JsonPrimitive).content)
        }
    }

    @Test
    fun `a start the computer blocked shows its problems' sentences and is not read as started`() = blocking {
        AutomationsRig().use { rig ->
            rig.gateway.onAction("runAgent") {
                GatewayReply.Ok(
                    obj("""{"success":false,"error":"Trust /work/atlas first.","blocked":{"problems":[{"code":"needs_trust","text":"Not trusted yet."},{"code":"model_unreachable","text":"The model cannot be reached."},{"code":"model_no_endpoint","text":"The model cannot be reached."}]}}"""),
                )
            }
            val result = rig.calls.run(digest, null)
            assertEquals(AgentsCalls.Result.Failed(AgentFailure.Said("Not trusted yet. The model cannot be reached.")), result)
            assertEquals(0, rig.refreshes)
        }
    }

    @Test
    fun `a refusal shows the computer's sentence, and the generic one only for a bare or repeated code`() = blocking {
        AutomationsRig().use { rig ->
            suspend fun refused(body: String): AgentsCalls.Result<String?> {
                rig.gateway.onAction("runAgent") { GatewayReply.Ok(obj(body)) }
                return rig.calls.run(digest, null)
            }
            assertEquals(
                AgentsCalls.Result.Failed(AgentFailure.Said("Automations are switched off.")),
                refused("""{"success":false,"error":"Automations are switched off.","errorCode":"ai_off"}"""),
            )
            val unworded = AgentsCalls.Result.Failed(AgentFailure.Unworded)
            assertEquals(unworded, refused("""{"success":false,"error":"ai_off","errorCode":"ai_off"}"""))
            assertEquals(unworded, refused("""{"success":false,"errorCode":"ai_off"}"""))
            assertEquals(unworded, refused("""{"success":false,"blocked":{"problems":[{"code":"needs_trust"}]}}"""))
        }
    }

    @Test
    fun `an answer to a replaced ask says so`() = blocking {
        AutomationsRig().use { rig ->
            rig.gateway.onAction("resolvePermission") { GatewayReply.Ok(obj("""{"success":false,"error":"stale_ask"}""")) }
            assertEquals(AgentFailure.Stale, rig.calls.answer(waiting, WaitingChoice.Once))
        }
    }

    @Test
    fun `Only this time answers in that run's chat with the ask it saw`() = blocking {
        AutomationsRig().accepting("resolvePermission").use { rig ->
            assertNull(rig.calls.answer(waiting, WaitingChoice.Once))
            val call = rig.gateway.actionsNamed("resolvePermission").single()
            assertEquals("run-1", call.sessionId)
            assertEquals("call-9", (call.params["toolCallId"] as JsonPrimitive).content)
            assertEquals("true", (call.params["allowed"] as JsonPrimitive).content)
            assertEquals(1, rig.refreshes)
        }
    }

    @Test
    fun `Skip denies the call and ending denies it first, then stops the run`() = blocking {
        AutomationsRig().accepting("resolvePermission", "cancel").use { rig ->
            rig.calls.answer(waiting, WaitingChoice.Skip)
            assertEquals("false", (rig.gateway.actionsNamed("resolvePermission").single().params["allowed"] as JsonPrimitive).content)
            assertEquals(emptyList(), rig.gateway.actionsNamed("cancel"))
            rig.calls.answer(waiting, WaitingChoice.End)
            val order = rig.gateway.actionsNamed("resolvePermission").drop(1).map { it.method } + rig.gateway.actionsNamed("cancel").map { it.method }
            assertEquals(listOf("resolvePermission", "cancel"), order)
            assertEquals("run-1", rig.gateway.actionsNamed("cancel").single().sessionId)
        }
    }

    @Test
    fun `the pause of an automation names its scope and a read-only import sends nothing`() = blocking {
        AutomationsRig().accepting("setAgentPaused").use { rig ->
            assertNull(rig.calls.setPaused(digest, true))
            val params = rig.gateway.actionsNamed("setAgentPaused").single().params
            assertEquals("project", (params["scope"] as JsonPrimitive).content)
            assertEquals("true", (params["paused"] as JsonPrimitive).content)
            assertNull(rig.calls.setPaused(digest.copy(source = "claude"), true))
            assertEquals(1, rig.gateway.actionsNamed("setAgentPaused").size)
        }
    }

    @Test
    fun `pausing everything and a refusal of it`() = blocking {
        AutomationsRig().accepting("setAgentsPaused").use { rig ->
            assertNull(rig.calls.setAllPaused(true))
            assertEquals("true", (rig.gateway.actionsNamed("setAgentsPaused").single().params["paused"] as JsonPrimitive).content)
            rig.gateway.onAction("setAgentsPaused") { GatewayReply.Ok(buildJsonObject { put("success", false); put("reason", "folder_missing:/x") }) }
            assertEquals(AgentFailure.Said("folder_missing:/x"), rig.calls.setAllPaused(false))
        }
    }

    @Test
    fun `no answer from the computer is no answer`() = blocking {
        val rig = AutomationsRig()
        rig.close()
        assertEquals(AgentFailure.NoAnswer, rig.calls.setAllPaused(true))
        assertIs<AgentsCalls.Result.Failed>(rig.calls.run(digest, null))
        assertNull(rig.calls.agents())
    }

    @Test
    fun `a refusal by the gateway reads as no answer`() = blocking {
        AutomationsRig().use { rig ->
            rig.gateway.onAction("setAgentsPaused") { GatewayReply.Error(403, 403, "Method not allowed for companion client") }
            assertEquals(AgentFailure.NoAnswer, rig.calls.setAllPaused(true))
        }
    }
}
