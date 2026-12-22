package app.mokun.companion.designs

import app.mokun.client.wire.ChatProjectEntry
import app.mokun.client.wire.DesignFact
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.projects.HostLine
import app.mokun.companion.projects.HostResult
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

private fun obj(text: String) = Json.parseToJsonElement(text) as JsonObject

class DesignLogicTest {
    private val units = obj(
        """{"units":[
          {"sessionId":"d1","unit":"artifacts/landing","modifiedAt":100,"pages":[{"ref":"artifacts/landing/a.html","title":"Hero","modifiedAt":90},{"ref":"artifacts/landing/b.html","modifiedAt":95},{"title":"no ref"}],"exports":["html","pdf"]},
          {"sessionId":"d1","unit":"artifacts/deck","modifiedAt":200,"pages":[{"ref":"artifacts/deck/index.html","modifiedAt":190}],"exports":["pdf","pptx"]},
          {"sessionId":"d1","unit":"artifacts/empty","pages":[]},
          {"unit":"artifacts/orphan","pages":[{"ref":"x.html"}]}]}""",
    )

    @Test
    fun `units keep readable pages, mark decks by their slide export and drop the rest`() {
        val decoded = assertNotNull(DesignListing.decodeUnits(units))
        assertEquals(listOf("artifacts/landing", "artifacts/deck"), decoded.map { it.unit })
        assertEquals(listOf("artifacts/landing/a.html", "artifacts/landing/b.html"), decoded[0].pages.map { it.ref })
        assertEquals(listOf(false, true), decoded.map { it.isDeck })
        assertNull(DesignListing.decodeUnits(obj("""{"success":false,"units":[]}""")))
        assertNull(DesignListing.decodeUnits(obj("{}")))
    }

    @Test
    fun `pages lead with the newest folder and a page is named by its title, else its file`() {
        val pages = DesignListing.pages(assertNotNull(DesignListing.decodeUnits(units)))
        assertEquals(listOf("artifacts/deck/index.html", "artifacts/landing/a.html", "artifacts/landing/b.html"), pages.map { it.page.ref })
        assertEquals(listOf("index", "Hero", "b"), pages.map { it.page.label })
        assertEquals("d1/artifacts/deck/index.html@190", pages.first().pictureKey)
    }

    @Test
    fun `designs are the design projects that have a chat, newest chat first, with their folder`() {
        val catalog = listOf(
            ChatProjectEntry("p1", "Landing", design = DesignFact("f1")),
            ChatProjectEntry("p2", "Poster", design = DesignFact()),
            ChatProjectEntry("p3", "Chats only"),
            ChatProjectEntry("p4", "Never opened", design = DesignFact()),
        )
        val chats = listOf(
            SessionSummary("c1", projectId = "p1", updatedAt = 10.0),
            SessionSummary("c2", projectId = "p1", updatedAt = 30.0),
            SessionSummary("c3", projectId = "p2", updatedAt = 50.0),
        )
        val designs = DesignListing.summaries(catalog, mapOf("f1" to "Marketing"), chats)
        assertEquals(listOf("p2", "p1"), designs.map { it.id })
        assertEquals(listOf(null, "Marketing"), designs.map { it.folderName })
        assertEquals("c2", designs[1].readingChatId)
    }

    @Test
    fun `comments read as the computer keeps them, a stale write reads as the current pins`() {
        val listed = DesignComments.decode(obj("""{"revision":4,"comments":[{"id":"k1","text":"Bigger logo","author":"user","sentAt":"2026-12-20T10:00:00Z"},{"id":"k2","text":"Done","author":"mokun","resolved":true},{"text":"no id"}]}"""))
        assertNotNull(listed)
        assertEquals(4L, listed.revision)
        assertEquals(listOf("k1"), listed.open.map { it.id })
        assertTrue(listed.comments[0].isSent)
        assertTrue(listed.comments[1].fromMokun)
        val conflict = obj("""{"success":false,"conflict":true,"revision":7,"comments":[]}""")
        assertTrue(DesignComments.isConflict(conflict))
        assertEquals(7L, DesignComments.decode(conflict)?.revision)
        assertNull(DesignComments.decode(obj("""{"success":false}""")))
    }

    private class Script(val replies: MutableList<HostResult<JsonObject>>) {
        val calls = mutableListOf<Pair<String, JsonObject>>()
        val line = HostLine { method, params -> calls += method to params; replies.removeFirst() }
    }

    private val page = DesignPageRef("d1", DesignPage("artifacts/landing/a.html", null, 1.0), false, emptyList())

    @Test
    fun `a stale revision is retried once on the revision the computer named, with a whole-page anchor`() {
        val script = Script(mutableListOf(
            HostResult.Done(obj("""{"success":false,"conflict":true,"revision":7,"comments":[]}""")),
            HostResult.Done(obj("""{"success":true,"revision":8,"comments":[{"id":"k9","text":"Bigger logo"}]}""")),
        ))
        val saved = runBlocking { DesignCalls { script.line }.addComment(page, 3, "Bigger logo", "Whole page") }
        assertEquals(8L, saved?.revision)
        val revisions = script.calls.map { it.second["baseRevision"]!!.jsonPrimitive.content }
        assertEquals(listOf("3", "7"), revisions)
        val op = script.calls[0].second["ops"]!!.jsonArray[0].jsonObject
        assertEquals("add", op["op"]!!.jsonPrimitive.content)
        assertEquals("body", op["anchor"]!!.jsonObject["selector"]!!.jsonPrimitive.content)
        assertEquals("Whole page", op["anchor"]!!.jsonObject["label"]!!.jsonPrimitive.content)
    }

    @Test
    fun `two conflicts in a row, or no answer, save nothing`() {
        val conflict = HostResult.Done(obj("""{"success":false,"conflict":true,"revision":7,"comments":[]}"""))
        assertNull(runBlocking { DesignCalls { Script(mutableListOf(conflict, conflict)).line }.addComment(page, 3, "x", "Whole page") })
        assertNull(runBlocking { DesignCalls { Script(mutableListOf(HostResult.NoAnswer)).line }.addComment(page, 3, "x", "Whole page") })
    }

    @Test
    fun `a send names its pins and a client id, and a refusal carries the computer's words`() {
        val script = Script(mutableListOf(
            HostResult.Done(obj("""{"success":false,"error":"The chat is busy"}""")),
            HostResult.Done(obj("""{"success":true,"revision":9,"comments":[{"id":"k9","text":"t","sentAt":"2026-12-22T09:00:00Z"}]}""")),
        ))
        val calls = DesignCalls { script.line }
        val refused = runBlocking { calls.send(page, listOf("k9"), "send-1") }
        assertEquals(DesignSend.Refused("The chat is busy"), refused)
        val sent = runBlocking { calls.send(page, null, "send-2") }
        assertIs<DesignSend.Sent>(sent)
        assertEquals("send-1", script.calls[0].second["clientMessageId"]!!.jsonPrimitive.content)
        assertEquals(listOf("k9"), script.calls[0].second["pinIds"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertNull(script.calls[1].second["pinIds"])
    }

    @Test
    fun `the same pins sent again carry the same send id`() {
        val script = Script(mutableListOf(
            HostResult.Done(obj("""{"success":true,"revision":0,"comments":[]}""")),
            HostResult.Done(obj("""{"success":true,"revision":1,"comments":[{"id":"k1","text":"t"}]}""")),
            HostResult.Done(obj("""{"success":false,"error":"busy"}""")),
            HostResult.Done(obj("""{"success":true,"revision":1,"comments":[{"id":"k1","text":"t"}]}""")),
            HostResult.Done(obj("""{"success":true,"revision":1,"comments":[{"id":"k1","text":"t","sentAt":"2026-12-22T09:00:00Z"}]}""")),
        ))
        val scope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Unconfined)
        val model = DesignCommentsModel(scope, DesignCalls { script.line }, page, "Whole page")
        model.submit("t") {}
        // submit saved the comment and the first send was refused; sending that comment again repeats its id
        val first = script.calls.first { it.first == "sendArtifactComments" }.second["clientMessageId"]!!.jsonPrimitive.content
        model.resend(model.ui.value.comments.comments.single())
        val sends = script.calls.filter { it.first == "sendArtifactComments" }.map { it.second["clientMessageId"]!!.jsonPrimitive.content }
        assertEquals(listOf(first, first), sends)
        assertEquals(null, model.ui.value.failure)
        assertTrue(model.ui.value.comments.comments.single().isSent)
    }
}
