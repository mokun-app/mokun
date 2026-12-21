package app.mokun.companion.chats

import app.mokun.client.wire.SessionSummary
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class ChatListLayoutTest {
    private val zone = ZoneId.of("Europe/Berlin")
    private val now = ZonedDateTime.of(2026, 3, 18, 15, 0, 0, 0, zone).toInstant().toEpochMilli()

    private fun at(daysAgo: Long, hour: Int = 10) = ZonedDateTime.of(2026, 3, 18, hour, 0, 0, 0, zone).minusDays(daysAgo).toInstant().toEpochMilli().toDouble()

    private fun chat(id: String, daysAgo: Long, pinned: Boolean = false, archived: Boolean = false, kind: String? = null, project: String? = null) =
        SessionSummary(
            id = id, title = id, updatedAt = at(daysAgo), kind = kind, projectId = project,
            pinnedAt = if (pinned) 1.0 else null, archivedAt = if (archived) 1.0 else null,
        )

    @Test
    fun `pinned chats lead and the date groups follow in order`() {
        val sessions = listOf(chat("old", 30), chat("today", 0), chat("pin", 40, pinned = true), chat("yesterday", 1), chat("week", 4))
        val layout = ChatListLayout.make(sessions, ListScope.Recents, now, zone)
        assertEquals(listOf("pin", "today", "yesterday", "week", "old"), layout.rows.map { it.id })
    }

    @Test
    fun `inside a group the runtime's order is kept`() {
        val sessions = listOf(chat("b", 0), chat("a", 0), chat("c", 0))
        assertEquals(listOf("b", "a", "c"), ChatListLayout.make(sessions, ListScope.Recents, now, zone).rows.map { it.id })
    }

    @Test
    fun `archived chats leave the list and are counted for the archive row`() {
        val layout = ChatListLayout.make(listOf(chat("a", 0), chat("b", 0, archived = true)), ListScope.Recents, now, zone)
        assertEquals(listOf("a"), layout.rows.map { it.id })
        assertEquals(1, layout.archivedCount)
        assertTrue(layout.showsArchiveRow)
    }

    @Test
    fun `a project scope keeps only that project`() {
        val sessions = listOf(chat("a", 0, project = "p1"), chat("b", 0, project = "p2"), chat("c", 0))
        assertEquals(listOf("a"), ChatListLayout.make(sessions, ListScope.Project("p1"), now, zone).rows.map { it.id })
    }

    @Test
    fun `the date buckets cut at local midnight and a future time counts as today`() {
        fun bucket(millis: Double) = SessionDateBucket.of(false, millis.toLong(), now, zone)
        assertEquals(SessionDateBucket.Today, bucket(at(0, 0)))
        assertEquals(SessionDateBucket.Yesterday, bucket(at(1, 23)))
        assertEquals(SessionDateBucket.PreviousWeek, bucket(at(7)))
        assertEquals(SessionDateBucket.Older, bucket(at(8)))
        assertEquals(SessionDateBucket.Today, bucket(now + 3_600_000.0))
    }

    @Test
    fun `a code chat gets no row actions and an archived chat can only return or go`() {
        assertEquals(emptyList(), ChatRowPolicy.menu(chat("c", 0, kind = "code")))
        assertEquals(listOf(ChatRowAction.Restore, ChatRowAction.Delete), ChatRowPolicy.menu(chat("a", 0, archived = true)))
        assertEquals(ChatRowAction.Unpin, ChatRowPolicy.leadingSwipe(chat("p", 0, pinned = true)).single())
        assertEquals(ChatRowAction.Archive, ChatRowPolicy.trailingSwipe(chat("n", 0)).first())
    }
}
