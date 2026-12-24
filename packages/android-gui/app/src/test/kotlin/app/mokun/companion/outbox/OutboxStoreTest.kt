package app.mokun.companion.outbox

import app.mokun.client.api.CompanionActions
import app.mokun.client.api.SendResult
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.DeviceToken
import app.mokun.client.net.PinnedHttp
import app.mokun.companion.offline.OfflineFiles
import app.mokun.companion.support.TestContracts
import app.mokun.kit.outbox.Enqueued
import app.mokun.kit.outbox.OutboxQueue
import app.mokun.testing.FakeGateway
import app.mokun.testing.GatewayReply
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl

@OptIn(ExperimentalCoroutinesApi::class)
class OutboxStoreTest {
    private val dir: File = createTempDirectory("outbox").toFile()
    private val gateway = FakeGateway().start()
    private val io = Dispatchers.IO.limitedParallelism(1)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var up = false

    private val actions = CompanionActions(
        PinnedHttp(gateway.fingerprint, { DeviceToken(FakeGateway.DEFAULT_TOKEN) }, object : ClientHeaders {
            override fun uiLocale() = "en"

            override fun timeZoneId() = "Europe/Berlin"
        }),
        { if (up) gateway.baseUrl else null as HttpUrl? },
        TestContracts.assets.lanes,
        { null },
    )

    @AfterTest
    fun cleanUp() {
        scope.cancel()
        gateway.close()
        dir.deleteRecursively()
    }

    private fun store() = OutboxStore(OfflineFiles(File(dir, "host")), io, scope, clock = { 1_000L })

    private fun blocking(block: suspend CoroutineScope.() -> Unit) = runBlocking(Dispatchers.IO) { withTimeout(30.seconds) { block() } }

    private fun sent() = gateway.actionsNamed("sendMessage")

    @Test
    fun `messages typed offline survive a relaunch with their ids and order`() = blocking {
        val first = store().also { it.load() }
        first.enqueue("one", "chat-1", OutboxQueue.CHAT, "id-1")
        first.enqueue("two", "chat-1", OutboxQueue.CHAT, "id-2")
        first.settle()
        val second = store().also { it.load() }
        assertEquals(listOf("id-1" to "one", "id-2" to "two"), second.queue.value.items.map { it.id to it.text })
    }

    @Test
    fun `a damaged file reads as an empty outbox`() = blocking {
        File(dir, "host").mkdirs()
        File(dir, "host/outbox.json").writeText("{\"items\":[{\"id\":")
        val store = store().also { it.load() }
        assertTrue(store.queue.value.items.isEmpty())
        assertFalse(File(dir, "host/outbox.json").exists())
    }

    @Test
    fun `a flush sends in order, each with its own id, to its own chat, and empties the queue`() = blocking {
        val store = store().also { it.load() }
        store.enqueue("one", "chat-1", OutboxQueue.CHAT, "id-1")
        store.enqueue("two", "chat-1", OutboxQueue.CHAT, "id-2")
        store.enqueue("other", "chat-2", OutboxQueue.CHAT, "id-3")
        up = true
        assertEquals(3, store.flushOver(OutboxQueue.CHAT, actions))
        assertEquals(listOf("one", "two", "other"), sent().map { it.params["text"]?.let { t -> (t as JsonPrimitive).content } })
        assertEquals(listOf("id-1", "id-2", "id-3"), sent().map { (it.params["clientMessageId"] as JsonPrimitive).content })
        assertEquals(listOf("chat-1", "chat-1", "chat-2"), sent().map { it.sessionId })
        assertTrue(store.queue.value.items.isEmpty())
        store.settle()
        assertTrue(store().also { it.load() }.queue.value.items.isEmpty())
    }

    @Test
    fun `while the computer is out of reach nothing leaves and every try carries the same id`() = blocking {
        val store = store()
        store.enqueue("one", "chat-1", OutboxQueue.CHAT, "id-1")
        assertEquals(0, store.flushOver(OutboxQueue.CHAT, actions))
        assertTrue(sent().isEmpty())
        assertEquals(1, store.queue.value.items.size)
        assertTrue(store.refusals.value.isEmpty())
        up = true
        assertEquals(1, store.flushOver(OutboxQueue.CHAT, actions))
        assertEquals(listOf("id-1"), sent().map { (it.params["clientMessageId"] as JsonPrimitive).content })
    }

    @Test
    fun `a refusal stops the queue at that message and keeps the order and the reason`() = blocking {
        val store = store()
        for (n in 1..3) store.enqueue("m$n", "chat-1", OutboxQueue.CHAT, "id-$n")
        up = true
        gateway.onAction("sendMessage") { call ->
            if ((call.params["clientMessageId"] as JsonPrimitive).content == "id-2") {
                GatewayReply.Ok(buildJsonObject { put("success", false); put("reason", "Context is full") })
            } else GatewayReply.Ok(buildJsonObject { put("success", true) })
        }
        assertEquals(1, store.flushOver(OutboxQueue.CHAT, actions))
        assertEquals(listOf("id-2", "id-3"), store.queue.value.items.map { it.id })
        assertEquals("Context is full", store.refusals.value["id-2"]?.reason)
        assertEquals(2, sent().size)
        store.edit("id-2", "m2 shorter")
        assertNull(store.refusals.value["id-2"])
        gateway.onAction("sendMessage") { GatewayReply.Ok(buildJsonObject { put("success", true) }) }
        assertEquals(2, store.flushOver(OutboxQueue.CHAT, actions))
        assertEquals("m2 shorter", (sent().last { (it.params["clientMessageId"] as JsonPrimitive).content == "id-2" }.params["text"] as JsonPrimitive).content)
    }

    @Test
    fun `a refused message holds only its own chat, and the other chats' messages go`() = blocking {
        val store = store()
        store.enqueue("gone", "chat-deleted", OutboxQueue.CHAT, "id-1")
        store.enqueue("behind it", "chat-deleted", OutboxQueue.CHAT, "id-2")
        store.enqueue("elsewhere", "chat-2", OutboxQueue.CHAT, "id-3")
        up = true
        gateway.onAction("sendMessage") { call ->
            if (call.sessionId == "chat-deleted") GatewayReply.Error(404, message = "No such chat")
            else GatewayReply.Ok(buildJsonObject { put("success", true) })
        }
        assertEquals(1, store.flushOver(OutboxQueue.CHAT, actions))
        assertEquals(listOf("id-1", "id-2"), store.queue.value.items.map { it.id })
        assertEquals("No such chat", store.refusals.value["id-1"]?.reason)
        assertEquals(listOf("id-1", "id-3"), sent().map { (it.params["clientMessageId"] as JsonPrimitive).content })
    }

    @Test
    fun `a send to a chat the computer no longer has strands its messages and leaves the other chats alone`() = blocking {
        val store = store().also { it.load() }
        store.enqueue("for the old chat", "chat-deleted", OutboxQueue.CHAT, "id-1")
        store.enqueue("another for it", "chat-deleted", OutboxQueue.CHAT, "id-2")
        store.enqueue("elsewhere", "chat-2", OutboxQueue.CHAT, "id-3")
        up = true
        gateway.onAction("sendMessage") { call ->
            if (call.sessionId == "chat-deleted") GatewayReply.Error(404, 404, "Session chat-deleted is not open in this runtime")
            else GatewayReply.Ok(buildJsonObject { put("success", true) })
        }
        assertEquals(1, store.flushOver(OutboxQueue.CHAT, actions))
        assertEquals(listOf("id-1", "id-2"), store.stranded.first().map { it.id })
        assertTrue(store.itemsOf("chat-deleted").first().isEmpty())
        assertTrue(store.refusals.value.isEmpty())
        assertEquals(listOf("id-1", "id-3"), sent().map { (it.params["clientMessageId"] as JsonPrimitive).content })
        store.settle()
        val again = store().also { it.load() }
        assertEquals(listOf("for the old chat", "another for it"), again.stranded.first().map { it.text })
        assertEquals(0, again.flushOver(OutboxQueue.CHAT, actions))
        assertEquals(2, sent().size)
    }

    @Test
    fun `a chat that left the list strands its messages before anything is sent to it`() = blocking {
        val old = store().also { it.load() }
        old.enqueue("for the old chat", "chat-deleted", OutboxQueue.CHAT, "id-1")
        old.enqueue("elsewhere", "chat-2", OutboxQueue.CHAT, "id-2")
        old.settle()
        val store = store()
        store.chatsGone(setOf("chat-deleted"))
        store.load()
        up = true
        assertEquals(1, store.flushOver(OutboxQueue.CHAT, actions))
        assertEquals(listOf("chat-2"), sent().map { it.sessionId })
        assertEquals(listOf("id-1"), store.stranded.first().map { it.id })
    }

    @Test
    fun `a message of a chat that is listed again waits for the person, also after a relaunch`() = blocking {
        val old = store().also { it.load() }
        old.enqueue("wait for it", "chat-hidden", OutboxQueue.CHAT, "id-1")
        old.chatsGone(setOf("chat-hidden"), setOf("chat-2"))
        old.settle()
        val store = store()
        store.chatsGone(emptySet(), setOf("chat-2", "chat-hidden"))
        store.load()
        assertTrue(store.stranded.first().isEmpty())
        assertEquals(listOf(true), store.itemsOf("chat-hidden").first().map { it.held })
        up = true
        assertEquals(0, store.flushOver(OutboxQueue.CHAT, actions))
        assertTrue(sent().isEmpty())
        store.retry("id-1", actions.asOutboxSender())
        while (store.queue.value.items.isNotEmpty()) delay(5)
        assertEquals(listOf("chat-hidden"), sent().map { it.sessionId })
    }

    @Test
    fun `the same list told again does not take back what a send found`() = blocking {
        val store = store().also { it.load() }
        store.chatsGone(emptySet(), setOf("chat-deleted"))
        store.enqueue("too late", "chat-deleted", OutboxQueue.CHAT, "id-1")
        up = true
        gateway.onAction("sendMessage") { GatewayReply.Error(404, 404, "Session chat-deleted is not open in this runtime") }
        store.flushOver(OutboxQueue.CHAT, actions)
        store.chatsGone(emptySet(), setOf("chat-deleted"))
        assertEquals(listOf("id-1"), store.stranded.first().map { it.id })
    }

    @Test
    fun `a message for a chat whose folder is away waits, and goes by itself once it is back`() = blocking {
        val store = store().also { it.load() }
        store.enqueue("later", "chat-away", "repo-7", "id-1")
        store.enqueue("now", "chat-2", "repo-7", "id-2")
        val listed = setOf("chat-away", "chat-2")
        store.chatsGone(emptySet(), listed, unavailable = setOf("chat-away"))
        up = true
        assertEquals(1, store.flushOver("repo-7", actions))
        assertEquals(listOf("chat-2"), sent().map { it.sessionId })
        assertTrue(store.stranded.first().isEmpty())
        assertEquals(listOf(false), store.itemsOf("chat-away").first().map { it.held })
        val retrying = launch { store.sendWhileConnected("repo-7", MutableStateFlow(true), actions.asOutboxSender(), firstPauseMs = 5, lastPauseMs = 20) }
        delay(100)
        assertEquals(1, sent().size)
        store.chatsGone(emptySet(), listed)
        while (store.queue.value.items.isNotEmpty()) delay(5)
        assertEquals(listOf("chat-2", "chat-away"), sent().map { it.sessionId })
        retrying.cancel()
    }

    @Test
    fun `a stranded message stays until it is deleted`() = blocking {
        val store = store().also { it.load() }
        store.enqueue("keep me", "chat-deleted", OutboxQueue.CHAT, "id-1")
        store.enqueue("elsewhere", "chat-2", OutboxQueue.CHAT, "id-2")
        store.chatsGone(setOf("chat-deleted"))
        store.settle()
        val again = store().also { it.load() }
        assertEquals(listOf("keep me"), again.stranded.first().map { it.text })
        again.withdraw("id-1")
        again.settle()
        val after = store().also { it.load() }
        assertTrue(after.stranded.first().isEmpty())
        assertEquals(listOf("id-2"), after.queue.value.items.map { it.id })
    }

    @Test
    fun `a message that got no answer is tried again while the connection stands`() = blocking {
        val store = store()
        val tried = java.util.concurrent.atomic.AtomicInteger()
        val sender = OutboxSender {
            if (tried.incrementAndGet() < 3) SendResult.Rejected(SendResult.UNREACHABLE_CODE, null) else SendResult.Sent
        }
        val connected = MutableStateFlow(false)
        val retrying = launch { store.sendWhileConnected(OutboxQueue.CHAT, connected, sender, firstPauseMs = 5, lastPauseMs = 20) }
        store.enqueue("one", "chat-1", OutboxQueue.CHAT, "id-1")
        delay(100)
        assertEquals(0, tried.get())
        connected.value = true
        while (store.queue.value.items.isNotEmpty()) delay(5)
        assertEquals(3, tried.get())
        retrying.cancel()
    }

    @Test
    fun `a refused message is not sent over and over`() = blocking {
        val store = store()
        val tried = java.util.concurrent.atomic.AtomicInteger()
        val sender = OutboxSender {
            tried.incrementAndGet()
            SendResult.Rejected(null, "Context is full")
        }
        store.enqueue("one", "chat-1", OutboxQueue.CHAT, "id-1")
        val retrying = launch { store.sendWhileConnected(OutboxQueue.CHAT, MutableStateFlow(true), sender, firstPauseMs = 5, lastPauseMs = 20) }
        delay(200)
        assertEquals(1, tried.get())
        retrying.cancel()
    }

    @Test
    fun `two triggers at once never send a message twice`() = blocking {
        val store = store()
        store.enqueue("one", "chat-1", OutboxQueue.CHAT, "id-1")
        store.enqueue("two", "chat-1", OutboxQueue.CHAT, "id-2")
        up = true
        gateway.onAction("sendMessage") { GatewayReply.Hang(300) }
        val runs = listOf(async { store.flushOver(OutboxQueue.CHAT, actions) }, async { store.flushOver(OutboxQueue.CHAT, actions) }).awaitAll()
        assertEquals(2, runs.sum())
        assertEquals(listOf("id-1", "id-2"), sent().map { (it.params["clientMessageId"] as JsonPrimitive).content })
    }

    @Test
    fun `a code chat's messages wait for its own surface`() = blocking {
        val store = store()
        store.enqueue("chat text", "c1", OutboxQueue.CHAT, "id-1")
        store.enqueue("code text", "c2", "repo-7", "id-2")
        up = true
        assertEquals(1, store.flushOver("repo-7", actions))
        assertEquals(listOf("id-1"), store.queue.value.items.map { it.id })
        assertEquals("c2", sent().single().sessionId)
    }

    @Test
    fun `the composer seam takes twenty per chat in order, refuses the next, and accepts a repeat of one that waits`() {
        val store = store()
        val seam = store.composerFor(OutboxQueue.CHAT)
        repeat(20) { assertTrue(seam.enqueue("text $it", "chat-1", "id-$it")) }
        assertFalse(seam.enqueue("one too many", "chat-1", "id-x"))
        assertTrue(seam.enqueue("text 3", "chat-1", "id-3"))
        assertEquals(Enqueued.Added, store.enqueue("elsewhere", "chat-2", OutboxQueue.CHAT, "id-y"))
        assertEquals(21, store.queue.value.items.size)
        assertFalse(seam.enqueue("  ", "chat-3", "id-z"))
    }

    @Test
    fun `after its session ended the composer seam keeps nothing`() {
        val store = store()
        val seam = store.composerFor(OutboxQueue.CHAT)
        scope.cancel()
        assertFalse(seam.enqueue("late", "chat-1", "id-late"))
        assertTrue(store.queue.value.items.isEmpty())
    }

    @Test
    fun `a gateway without a runtime leaves the message waiting, unmarked`() = blocking {
        val store = store()
        store.enqueue("one", "chat-1", OutboxQueue.CHAT, "id-1")
        up = true
        gateway.onAction("sendMessage") { GatewayReply.Raw(503, """{"error":"runtime_not_running"}""") }
        assertEquals(0, store.flushOver(OutboxQueue.CHAT, actions))
        assertEquals(1, store.queue.value.items.size)
        assertTrue(store.refusals.value.isEmpty())
    }

    @Test
    fun `a message pulled back to edit is gone from the queue and from the disk`() = blocking {
        val store = store().also { it.load() }
        store.enqueue("draft me", "chat-1", OutboxQueue.CHAT, "id-1")
        store.withdraw("id-1")
        store.settle()
        assertTrue(store().also { it.load() }.queue.value.items.isEmpty())
    }

    @Test
    fun `a message typed before the file was read is kept behind the older ones`() = blocking {
        val old = store().also { it.load() }
        old.enqueue("old", "chat-1", OutboxQueue.CHAT, "id-old")
        old.settle()
        val fresh = store()
        fresh.enqueue("new", "chat-1", OutboxQueue.CHAT, "id-new")
        fresh.load()
        assertEquals(listOf("id-old", "id-new"), fresh.queue.value.items.map { it.id })
        assertEquals("old", fresh.queue.value.items.first().text)
        fresh.settle()
        assertEquals(listOf("id-old", "id-new"), store().also { it.load() }.queue.value.items.map { it.id })
    }
}
