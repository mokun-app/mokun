package app.mokun.companion.files

import app.mokun.client.api.Fetched
import app.mokun.companion.projects.HostLine
import app.mokun.companion.projects.HostResult
import app.mokun.testing.GatewayReply
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class FileViewerModelTest {
    private fun <T> within(block: suspend () -> T): T = runBlocking(Dispatchers.IO) { withTimeout(20_000) { block() } }

    private fun model(rig: FilesRig, ref: String, handoff: FileHandoff = RecordingHandoff(), offered: List<String>? = null) =
        FileViewerModel(CoroutineScope(SupervisorJob() + Dispatchers.IO), rig.files, ref, ref.substringAfterLast('/'), handoff, offered)

    private fun FileViewerModel.settled(): ViewerContent = within { content.first { it !is ViewerContent.Loading } }

    private fun FilesRig.serve(ref: String, body: String, type: String = "text/plain") =
        gateway.onRoute("GET /api/artifacts/s1/$ref") { GatewayReply.Raw(200, body, mapOf("Content-Type" to type)) }

    @Test
    fun `a markdown file is read whole and a text file in blocks of lines`() {
        FilesRig().use { rig ->
            rig.serve("library/notes.md", "# Route\n\nStart at the gate.")
            assertEquals(ViewerContent.Markdown("# Route\n\nStart at the gate."), model(rig, "library/notes.md").settled())
            rig.serve("artifacts/log.txt", (1..100).joinToString("\n") { "line $it" })
            val text = model(rig, "artifacts/log.txt").settled()
            assertIs<ViewerContent.Text>(text)
            assertEquals(3, text.chunks.size)
            assertEquals((1..100).joinToString("\n") { "line $it" }, text.chunks.joinToString("\n"))
        }
    }

    @Test
    fun `a page is not downloaded, the web view loads it`() {
        FilesRig().use { rig ->
            assertEquals(ViewerContent.Page, model(rig, "artifacts/report.html").content.value)
            assertTrue(rig.gateway.requests.isEmpty())
        }
    }

    @Test
    fun `a file the computer refuses shows its own words, and a retry reads it again`() {
        FilesRig().use { rig ->
            rig.gateway.onRoute("GET /api/artifacts/s1/library/notes.md") { GatewayReply.Raw(404, """{"error":"File not found"}""") }
            val shown = model(rig, "library/notes.md")
            assertEquals(ViewerContent.Failed(FileFailure.Refused(404, "File not found")), shown.settled())
            rig.serve("library/notes.md", "back again")
            shown.load()
            assertEquals(ViewerContent.Markdown("back again"), within { shown.content.first { it is ViewerContent.Markdown } })
        }
    }

    @Test
    fun `a computer that is gone is told apart from a refusal`() {
        FilesRig().use { rig ->
            rig.gateway.close()
            assertEquals(ViewerContent.Failed(FileFailure.Unreachable), model(rig, "library/notes.md").settled())
        }
    }

    @Test
    fun `a PDF is fetched to a copy that is removed when the viewer closes`() {
        FilesRig().use { rig ->
            rig.serve("uploads/paper.pdf", "%PDF-1.4 fake", "application/pdf")
            val shown = model(rig, "uploads/paper.pdf")
            val pdf = shown.settled()
            assertIs<ViewerContent.Pdf>(pdf)
            assertTrue(pdf.file.exists())
            assertEquals("paper.pdf", pdf.file.name)
            shown.close()
            within { while (pdf.file.parentFile.exists()) kotlinx.coroutines.delay(20) }
            assertFalse(pdf.file.exists())
        }
    }

    @Test
    fun `a file for another app is fetched on demand and given by its own name and type`() {
        FilesRig().use { rig ->
            rig.serve("artifacts/deck.pptx", "SLIDES", "application/octet-stream")
            val handoff = RecordingHandoff()
            val shown = model(rig, "artifacts/deck.pptx", handoff)
            assertEquals(ViewerContent.System, shown.content.value)
            assertTrue(rig.gateway.requests.isEmpty(), "nothing is fetched before the person asks")
            shown.hand(ShareFormat.File) { file, mime -> handoff.open(file, mime) }
            within { shown.handingOff.first { it == Handoff.Idle && handoff.opened.isNotEmpty() } }
            assertEquals("deck.pptx", handoff.opened.single().first.name)
            assertEquals(listOf("SLIDES"), handoff.bodies)
        }
    }

    @Test
    fun `no app to take the file says so and a failed fetch says why`() {
        FilesRig().use { rig ->
            rig.serve("artifacts/deck.pptx", "SLIDES")
            val handoff = RecordingHandoff(accepts = false)
            val shown = model(rig, "artifacts/deck.pptx", handoff)
            shown.hand(ShareFormat.File) { f, m -> handoff.open(f, m) }
            assertEquals(Handoff.NoApp, within { shown.handingOff.first { it !is Handoff.Preparing && it != Handoff.Idle } })
            rig.gateway.onRoute("GET /api/artifacts/s1/artifacts/deck.pptx") { GatewayReply.Raw(500, """{"error":"disk full"}""") }
            shown.dismissHandoff()
            shown.hand(ShareFormat.File) { f, m -> handoff.open(f, m) }
            assertEquals(Handoff.Failed(FileFailure.Refused(500, "disk full")), within { shown.handingOff.first { it is Handoff.Failed } })
        }
    }

    @Test
    fun `a page is shared as the computer's PDF export`() {
        FilesRig().use { rig ->
            rig.gateway.onRoute("GET /api/artifacts/s1/artifacts/report.html") { request ->
                GatewayReply.Raw(200, if (request.url.queryParameter("export") == "pdf") "PDFBYTES" else "<p>", mapOf("Content-Type" to "application/pdf"))
            }
            val handoff = RecordingHandoff()
            val shown = model(rig, "artifacts/report.html", handoff)
            shown.hand(ShareFormat.Pdf) { f, m -> handoff.share(f, m) }
            within { shown.handingOff.first { it == Handoff.Idle && handoff.shared.isNotEmpty() } }
            assertEquals("report.pdf", handoff.shared.single().first.name)
            assertEquals("application/pdf", handoff.shared.single().second)
            assertEquals(listOf("PDFBYTES"), handoff.bodies)
        }
    }

    @Test
    fun `a code chat reads a repo file from its folders when the chat has no such file`() {
        val asked = mutableListOf<String>()
        val line = HostLine { method, params ->
            asked += method + ":" + params["root"].toString()
            if ("working-folder" in params["root"].toString()) {
                HostResult.Done(buildJsonObject { put("contentBase64", "aGVsbG8gcmVwbw==") })
            } else {
                HostResult.Refused("outside")
            }
        }
        FilesRig(workspace = line).use { rig ->
            rig.gateway.onRoute("GET /api/artifacts/s1/src/main.kt") { GatewayReply.Raw(404, """{"error":"nope"}""") }
            val got = within { rig.files.bytes("src/main.kt") }
            assertIs<Fetched.Done<ByteArray>>(got)
            assertEquals("hello repo", String(got.value))
            assertTrue(asked.first().startsWith("readWorkspaceFile"))
        }
    }

    @Test
    fun `a chat without a code surface never asks the folders, and a computer path is never read`() {
        val asked = mutableListOf<String>()
        val line = HostLine { method, _ -> asked += method; HostResult.NoAnswer }
        FilesRig(workspace = line).use { rig ->
            rig.gateway.onRoute("GET /api/artifacts/s1/@fs/etc/passwd") { GatewayReply.Raw(404, "{}") }
            assertIs<Fetched.Refused>(within { rig.files.bytes("@fs/etc/passwd") })
            assertTrue(asked.isEmpty())
        }
    }
}
