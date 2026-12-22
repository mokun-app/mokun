package app.mokun.companion.library

import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chat.info.FileOrigin
import app.mokun.kit.lists.LibraryCategory
import app.mokun.kit.lists.ProjectFilesFilter
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

class LibraryLogicTest {
    private val reply = Json.parseToJsonElement(
        """{"success":true,"truncated":true,
          "projects":[{"id":"p1","name":"Atlas of the old town"},{"id":"p2","name":"Café guide"},{"name":"no id"}],
          "entries":[
           {"path":"artifacts/walk.md","area":"session","size":120,"modifiedAt":3000,"projectId":"p1","sessionId":"c1","sessionTitle":"Route ideas","inContext":true},
           {"path":"library/map.png","area":"library","size":9000,"modifiedAt":5000,"projectId":"p1","sessionId":"gone","origin":{"kind":"design","designName":"Atlas map"}},
           {"path":"artifacts/board.html","area":"session","modifiedAt":4000,"projectId":"p2","sessionId":"c2","sessionTitle":"Board","specKind":"dashboard"},
           {"path":"docs/old.txt","area":"project","modifiedAt":1000,"projectId":"p2"},
           {"area":"session","projectId":"p1"},
           "junk"]}""",
    ) as JsonObject

    private val listing = assertNotNull(LibraryLogic.decode(reply))

    @Test
    fun `a listing keeps the rows that read and drops the ones that do not`() {
        assertEquals(4, listing.entries.size)
        assertEquals(2, listing.projects.size)
        assertTrue(listing.truncated)
        assertEquals(FileOrigin.Design("Atlas map"), listing.entries[1].origin)
        assertNull(LibraryLogic.decode(Json.parseToJsonElement("""{"success":false,"entries":[]}""") as JsonObject))
        assertNull(LibraryLogic.decode(Json.parseToJsonElement("""{"projects":[]}""") as JsonObject))
    }

    @Test
    fun `categories come from the extension and a page's spec kind`() {
        val categories = listing.entries.associate { it.name to it.category }
        assertEquals(LibraryCategory.DOCUMENTS, categories["walk.md"])
        assertEquals(LibraryCategory.IMAGES, categories["map.png"])
        assertEquals(LibraryCategory.DASHBOARDS, categories["board.html"])
        assertEquals(listOf(LibraryCategory.DOCUMENTS, LibraryCategory.DASHBOARDS, LibraryCategory.IMAGES), LibraryLogic.categories(listing.entries))
    }

    @Test
    fun `counts and kind filters follow where the file lives`() {
        val counts = LibraryLogic.counts(listing.entries)
        assertEquals(4, counts[ProjectFilesFilter.ALL])
        assertEquals(1, counts[ProjectFilesFilter.KEPT])
        assertEquals(2, counts[ProjectFilesFilter.FROM_CHATS])
        assertEquals(1, counts[ProjectFilesFilter.IN_CONTEXT])
        val kept = LibraryLogic.filter(listing.entries, ProjectFilesFilter.KEPT, null, null, "") { listing.projectName(it) }
        assertEquals(listOf("map.png"), kept.map { it.name })
    }

    @Test
    fun `the newest change leads`() {
        val all = LibraryLogic.filter(listing.entries, ProjectFilesFilter.ALL, null, null, "") { listing.projectName(it) }
        assertEquals(listOf("map.png", "board.html", "walk.md", "old.txt"), all.map { it.name })
    }

    @Test
    fun `search matches a name, a chat title and a project name, ignoring case and accents`() {
        fun find(query: String) = LibraryLogic.filter(listing.entries, ProjectFilesFilter.ALL, null, null, query) { listing.projectName(it) }.map { it.name }
        assertEquals(listOf("walk.md"), find("ROUTE ideas"))
        assertEquals(listOf("board.html", "old.txt"), find("cafe"))
        assertEquals(listOf("map.png", "walk.md"), find("atlas"))
        assertEquals(listOf("map.png"), find("png"))
        assertEquals(emptyList(), find("zzz"))
    }

    @Test
    fun `a category and a project narrow the list together`() {
        val rows = LibraryLogic.filter(listing.entries, ProjectFilesFilter.ALL, LibraryCategory.DASHBOARDS, "p2", "") { listing.projectName(it) }
        assertEquals(listOf("board.html"), rows.map { it.name })
    }

    @Test
    fun `project chips appear for two projects, or for a selected one so it can be taken off`() {
        assertEquals(listOf("p1" to 2, "p2" to 2), LibraryLogic.projectChips(listing.entries, listing.projects, null).map { it.id to it.count })
        val onlyP1 = listing.entries.filter { it.projectId == "p1" }
        assertEquals(emptyList(), LibraryLogic.projectChips(onlyP1, listing.projects, null))
        assertEquals(listOf("p1" to 2, "p2" to 0), LibraryLogic.projectChips(onlyP1, listing.projects, "p2").map { it.id to it.count })
    }

    @Test
    fun `a file is read through the chat that made it, or one that can serve its project`() {
        val chats = listOf(SessionSummary("c1", projectId = "p1"), SessionSummary("code", kind = "code", projectId = "p1"), SessionSummary("c9", projectId = "p2"))
        val byId = listing.entries.associateBy { it.name }
        assertEquals("c1", LibraryLogic.readingSessionId(byId.getValue("walk.md"), chats))
        assertEquals("c2", LibraryLogic.readingSessionId(byId.getValue("board.html"), chats))
        assertEquals("c1", LibraryLogic.readingSessionId(byId.getValue("map.png"), chats), "its own chat is gone: a chat of the project serves it, never a code chat")
        assertNull(LibraryLogic.readingSessionId(byId.getValue("old.txt"), chats))
        assertNull(LibraryLogic.readingSessionId(byId.getValue("map.png"), listOf(SessionSummary("code", kind = "code", projectId = "p1"))))
    }
}
