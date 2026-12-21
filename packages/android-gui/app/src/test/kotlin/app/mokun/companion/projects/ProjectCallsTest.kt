package app.mokun.companion.projects

import app.mokun.testing.GatewayReply
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

class ProjectCallsTest {
    @Test
    fun `a method the computer refuses shows its own words, not a made-up success`() = blocking {
        ProjectRig().use { rig ->
            rig.gateway.onAction("updateChatProject") { GatewayReply.Error(403, 403, "Projects are read-only from the phone") }
            val result = rig.calls.update("p1", ProjectEdit(pinned = true))
            assertEquals(HostResult.Refused("Projects are read-only from the phone"), result)
        }
    }

    @Test
    fun `a refusal without words is a refusal without words`() = blocking {
        ProjectRig().use { rig ->
            rig.gateway.onAction("deleteProject") { GatewayReply.Raw(403) }
            assertEquals(HostResult.Refused(null), rig.calls.delete("/work/atlas", "p1"))
        }
    }

    @Test
    fun `an answer with success false is a refusal with its reason`() = blocking {
        ProjectRig().use { rig ->
            rig.gateway.onAction("updateChatProject") { GatewayReply.Ok(buildJsonObject { put("success", false); put("reason", "name taken") }) }
            assertEquals(HostResult.Refused("name taken"), rig.calls.update("p1", ProjectEdit(name = "A")))
        }
    }

    @Test
    fun `no computer is no answer`() = blocking {
        val rig = ProjectRig()
        rig.close()
        assertEquals(HostResult.NoAnswer, rig.calls.update("p1", ProjectEdit(pinned = true)))
    }

    @Test
    fun `only what changed is sent`() = blocking {
        ProjectRig().use { rig ->
            rig.gateway.onAction("updateChatProject") { GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            rig.calls.update("p1", ProjectEdit(name = "Atlas", archived = true))
            val params = rig.gateway.actionsNamed("updateChatProject").single().params
            assertEquals(setOf("id", "name", "archived"), params.keys)
            assertEquals(JsonPrimitive(true), params["archived"])
        }
    }

    @Test
    fun `a project made on the phone comes back with its id and folder`() = blocking {
        ProjectRig().use { rig ->
            rig.gateway.onAction("createChatProject") {
                GatewayReply.Ok(buildJsonObject { put("project", buildJsonObject { put("id", "p9"); put("name", "Garden"); put("workspaceRoot", "/work/garden") }) })
            }
            val made = assertIs<HostResult.Done<CreatedProject>>(rig.calls.create("Garden", "leaf", "sage")).value
            assertEquals(CreatedProject("p9", "Garden", "/work/garden", null, null), made)
            assertEquals("leaf", (rig.gateway.actionsNamed("createChatProject").single().params["icon"] as JsonPrimitive).content)
        }
    }

    @Test
    fun `a code runtime is never asked for projects`() = blocking {
        ProjectRig().use { rig ->
            val code = ProjectCalls(rig.line, HostSurface.Code)
            assertEquals(HostResult.Refused(null), code.update("p1", ProjectEdit(pinned = true)))
            assertEquals(0, rig.gateway.actions.size)
            assertNull((code.detail("p1") as? HostResult.Done)?.value)
        }
    }
}
