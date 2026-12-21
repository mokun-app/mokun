package app.mokun.companion.projects

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import org.junit.Assume.assumeTrue

/** The phone's table of allowed methods against the computer's own list, when the runtime source is beside it. */
class HostMethodsTest {
    private val source: File? = generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "packages/runtime/src/ipc/method-risk-map.ts") }
        .firstOrNull { it.exists() }

    private fun names(block: String): Set<String> = Regex("\"([A-Za-z]+)\"").findAll(block.replace(Regex("//[^\n]*"), "")).map { it.groupValues[1] }.toSet()

    private fun setBlock(text: String, name: String): String =
        Regex("$name[^=]*=\\s*new Set(?:<string>)?\\(\\[(.*?)\\]\\);", RegexOption.DOT_MATCHES_ALL).find(text)?.groupValues?.get(1) ?: error("$name not found")

    @Test
    fun `the chat table is the computer's companion list`() {
        val file = source
        assumeTrue("runtime source not beside the app", file != null)
        val text = file!!.readText()
        assertEquals(names(setBlock(text, "IPC_COMPANION_METHODS")), HostMethods.chatMethods)
    }

    @Test
    fun `a code runtime lacks exactly what its listener omits and adds the file read`() {
        val file = source
        assumeTrue("runtime source not beside the app", file != null)
        val text = file!!.readText()
        val omitted = names(setBlock(text, "COMPANION_GATEWAY_METHODS")) + names(setBlock(text, "COMPANION_CODE_OMITTED"))
        assertEquals(HostMethods.chatMethods - omitted + "readWorkspaceFile", HostMethods.codeMethods)
    }

    @Test
    fun `the project calls are chat-only`() {
        listOf("listProjects", "createChatProject", "updateChatProject", "deleteProject").forEach {
            assertTrue(HostMethods.allows(it, HostSurface.Chat), it)
            assertFalse(HostMethods.allows(it, HostSurface.Code), it)
        }
        assertFalse(HostMethods.allows("moveSessionToProject"))
    }
}
