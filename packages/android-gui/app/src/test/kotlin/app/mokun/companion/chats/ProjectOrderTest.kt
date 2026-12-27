package app.mokun.companion.chats

import app.mokun.client.wire.ChatProjectEntry
import app.mokun.client.wire.SessionSummary
import kotlin.test.Test
import kotlin.test.assertEquals

class ProjectOrderTest {
    private fun entry(id: String, order: Int? = null, pinned: Boolean = false) = ChatProjectEntry(id = id, name = id, pinned = pinned, order = order)

    private fun chat(project: String, updated: Double) = SessionSummary(id = "c-$project", projectId = project, updatedAt = updated)

    @Test
    fun `pinned first, then the computer's order, then activity, then name`() {
        val catalog = listOf(entry("busy"), entry("second", 2), entry("first", 1), entry("pinned", 9, pinned = true), entry("quiet"), entry("apart"))
        val groups = ProjectCatalog.groups(listOf(chat("busy", 5_000.0), chat("first", 1.0)), catalog)
        assertEquals(listOf("pinned", "first", "second", "busy", "apart", "quiet"), groups.map { it.id })
    }

    @Test
    fun `archived chats archived at the same moment sort by ascending id`() {
        val rows = listOf("b", "c", "a").map { SessionSummary(id = it, archivedAt = 5.0) } + SessionSummary(id = "z", archivedAt = 9.0)
        assertEquals(listOf("z", "a", "b", "c"), ChatListLayout.archived(rows).map { it.id })
    }
}
