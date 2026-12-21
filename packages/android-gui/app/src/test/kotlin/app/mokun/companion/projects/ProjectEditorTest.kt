package app.mokun.companion.projects

import app.mokun.companion.chats.ChatProjectGroup
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** A computer played by a script: answers by method, remembers every call. */
private class Script(val answers: MutableMap<String, (JsonObject) -> HostResult<JsonObject>> = mutableMapOf()) : HostLine {
    val calls = mutableListOf<Pair<String, JsonObject>>()

    override suspend fun call(method: String, params: JsonObject): HostResult<JsonObject> {
        calls += method to params
        return answers[method]?.invoke(params) ?: HostResult.NoAnswer
    }

    fun updates() = calls.filter { it.first == "updateChatProject" }.map { it.second }
}

private val ok = HostResult.Done(buildJsonObject { put("success", true) })

private fun detail(instructions: String?) = HostResult.Done(
    buildJsonObject { put("project", buildJsonObject { instructions?.let { put("instructions", it) } }) },
)

private val atlas = ChatProjectGroup("p1", "Atlas", emptyList(), "/work/atlas", "folder", "amber", pinned = false)

class ProjectEditorTest {
    private fun TestScope.edit(script: Script) = ProjectEditor.edit(this, ProjectCalls(script), atlas)

    @Test
    fun `an unchanged save sends nothing at all`() = runTest {
        val script = Script(mutableMapOf("getChatProject" to { detail("Be brief.") }, "updateChatProject" to { ok }))
        val editor = edit(script)
        testScheduler.advanceUntilIdle()
        editor.save()
        testScheduler.advanceUntilIdle()
        assertEquals(emptyList(), script.updates())
        assertEquals("p1", editor.ui.value.savedId)
    }

    @Test
    fun `instructions that were never read are not overwritten by a rename`() = runTest {
        val script = Script(mutableMapOf("getChatProject" to { HostResult.NoAnswer }, "updateChatProject" to { ok }))
        val editor = edit(script)
        testScheduler.advanceUntilIdle()
        assertEquals(InstructionsState.Failed, editor.ui.value.instructionsState)
        editor.setName("Atlas 2")
        editor.save()
        testScheduler.advanceUntilIdle()
        val sent = script.updates().single()
        assertEquals(setOf("id", "name"), sent.keys)
    }

    @Test
    fun `new instructions typed after a failed read are the person's own and are sent`() = runTest {
        val script = Script(mutableMapOf("getChatProject" to { HostResult.NoAnswer }, "updateChatProject" to { ok }))
        val editor = edit(script)
        testScheduler.advanceUntilIdle()
        editor.setInstructions("Write in German.")
        editor.save()
        testScheduler.advanceUntilIdle()
        assertEquals("Write in German.", script.updates().single()["instructions"]?.let { (it as kotlinx.serialization.json.JsonPrimitive).content })
    }

    @Test
    fun `a refused save stays open with the computer's words and keeps the name`() = runTest {
        val script = Script(mutableMapOf("getChatProject" to { detail("") }, "updateChatProject" to { HostResult.Refused("not allowed") }))
        val editor = edit(script)
        testScheduler.advanceUntilIdle()
        editor.setName("Renamed")
        editor.save()
        testScheduler.advanceUntilIdle()
        val ui = editor.ui.value
        assertEquals(ProjectFailure.Refused("not allowed"), ui.failure)
        assertNull(ui.savedId)
        assertEquals("Renamed", ui.name)
        assertTrue(ui.canSave)
    }

    @Test
    fun `a create whose instructions failed makes the next save an edit of the new project`() = runTest {
        var updates = 0
        val script = Script(
            mutableMapOf(
                "createChatProject" to { HostResult.Done(buildJsonObject { put("project", buildJsonObject { put("id", "p7"); put("name", "Garden") }) }) },
                "updateChatProject" to { if (++updates == 1) HostResult.NoAnswer else ok },
            ),
        )
        val editor = ProjectEditor.create(this, ProjectCalls(script))
        editor.setName("Garden")
        editor.setInstructions("Plants only.")
        editor.save()
        testScheduler.advanceUntilIdle()
        assertIs<ProjectFailure.NoAnswer>(editor.ui.value.failure)
        editor.save()
        testScheduler.advanceUntilIdle()
        assertEquals(1, script.calls.count { it.first == "createChatProject" }, "the project is made once")
        assertEquals("p7", editor.ui.value.savedId)
        assertEquals("p7", (script.updates().last()["id"] as kotlinx.serialization.json.JsonPrimitive).content)
    }

    @Test
    fun `a blank name cannot be saved`() = runTest {
        val editor = ProjectEditor.create(this, ProjectCalls(Script()))
        editor.setName("   ")
        assertTrue(!editor.ui.value.canSave)
    }
}
