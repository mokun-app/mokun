package app.mokun.kit.outbox

import kotlin.test.Test
import kotlin.test.assertEquals

class OutboxQueueTest {
    private fun item(id: String, session: String = "s1", surface: String = OutboxQueue.CHAT, text: String = "hello $id") =
        OutboxItem(id, session, surface, text, createdAt = 1)

    @Test
    fun aStrandedMessageIsNoLongerSentAndOtherChatsAreUntouched() {
        var queue = OutboxQueue()
        queue = queue.enqueue(item("a", session = "s1")).first.enqueue(item("b", session = "s2")).first
        val stranded = queue.strand(setOf("s1"))
        assertEquals(listOf("a"), stranded.stranded().map { it.id })
        assertEquals(listOf("b"), stranded.pending(OutboxQueue.CHAT).map { it.id })
        assertEquals(listOf("b"), stranded.withdraw("a").items.map { it.id })
        val back = stranded.unstrand(setOf("s1"))
        assertEquals(emptyList(), back.stranded())
        assertEquals(listOf("b"), back.pending(OutboxQueue.CHAT).map { it.id })
        assertEquals(queue, back.release("a"))
    }

    @Test
    fun keepsOrderAndRefusesBlankAndRepeats() {
        var queue = OutboxQueue()
        for (id in listOf("a", "b", "c")) queue = queue.enqueue(item(id)).first
        assertEquals(listOf("a", "b", "c"), queue.items.map { it.id })
        assertEquals(Enqueued.AlreadyWaiting, queue.enqueue(item("b")).second)
        assertEquals(Enqueued.Blank, queue.enqueue(item("d", text = " \n ")).second)
        assertEquals(3, queue.items.size)
    }

    @Test
    fun twentyPerChatNotPerQueue() {
        var queue = OutboxQueue()
        repeat(OutboxQueue.MAX_PER_CHAT) { queue = queue.enqueue(item("m$it")).first }
        val (same, outcome) = queue.enqueue(item("extra"))
        assertEquals(Enqueued.Full, outcome)
        assertEquals(20, same.items.size)
        assertEquals(Enqueued.Added, queue.enqueue(item("other", session = "s2")).second)
    }

    @Test
    fun withdrawAndEditKeepTheIdAndTheOrder() {
        val queue = listOf("a", "b", "c").fold(OutboxQueue()) { q, id -> q.enqueue(item(id)).first }
        val edited = queue.edit("b", "better")
        assertEquals(listOf("a", "b", "c"), edited.items.map { it.id })
        assertEquals("better", edited.items[1].text)
        assertEquals(queue, queue.edit("b", "  "))
        assertEquals(listOf("a", "c"), queue.withdraw("b").items.map { it.id })
    }

    @Test
    fun pendingIsPerSurfaceInOrder() {
        val queue = OutboxQueue()
            .enqueue(item("a")).first
            .enqueue(item("b", surface = "repo-1")).first
            .enqueue(item("c")).first
        assertEquals(listOf("a", "c"), queue.pending(OutboxQueue.CHAT).map { it.id })
        assertEquals(listOf("b"), queue.pending(OutboxQueue.surfaceKey("repo-1")).map { it.id })
    }
}
