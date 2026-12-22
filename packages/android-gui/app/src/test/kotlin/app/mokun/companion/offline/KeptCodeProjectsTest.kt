package app.mokun.companion.offline

import app.mokun.companion.chats.CodeCatalog
import app.mokun.companion.chats.CodeProject
import app.mokun.companion.chats.CodeProjectsReply
import app.mokun.companion.graph.HostCaller
import app.mokun.companion.graph.HostReply
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

class KeptCodeProjectsTest {
    private val dir: File = createTempDirectory("kept-code").toFile()

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private val copy = OfflineCopies(dir, Dispatchers.IO).forHost("h")
    private val answer = """{"enabled":true,"projects":[{"projectId":"p1","name":"orchard","live":true},{"projectId":"p2","name":"harbor","live":false}]}"""

    @Test
    fun `a saved answer reads back as it was`() = runBlocking {
        assertNull(copy.load())
        val saved = CodeProjectsReply(true, listOf(CodeProject("p1", "orchard", true), CodeProject("p2", "harbor", false)))
        copy.save(saved)
        assertEquals(saved, copy.load())
    }

    @Test
    fun `the catalog keeps what the computer answers and shows it when the computer is away`() = runBlocking {
        var up = true
        val caller = HostCaller { _, _ -> if (up) HostReply.Ok(Json.parseToJsonElement(answer) as JsonObject) else HostReply.Failed }
        val first = CodeCatalog(caller, copy)
        first.refresh()
        assertTrue(first.reply.value.showsInDrawer)

        up = false
        val afterRestart = CodeCatalog(caller, copy)
        assertFalse(afterRestart.reply.value.showsInDrawer)
        afterRestart.refresh()
        assertEquals(listOf("orchard", "harbor"), afterRestart.reply.value.projects.map { it.name })
        assertTrue(afterRestart.reply.value.showsInDrawer)
    }

    @Test
    fun `without a kept answer a failed refresh leaves no Code row`() = runBlocking {
        val catalog = CodeCatalog(HostCaller.None, copy)
        catalog.refresh()
        assertFalse(catalog.reply.value.showsInDrawer)
    }
}
