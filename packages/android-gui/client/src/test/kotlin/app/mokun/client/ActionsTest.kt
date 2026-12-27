package app.mokun.client

import app.mokun.client.api.ActionReply
import app.mokun.client.api.CompanionActions
import app.mokun.client.api.SendResult
import app.mokun.client.net.PinnedHttpConfig
import app.mokun.testing.FakeGateway
import app.mokun.testing.GatewayReply
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

class ActionsTest {
    @Test
    fun `the envelope names the chat only for the methods the contract scopes to one`() {
        FakeGateway().start().use { gateway ->
            val api = actions(gateway, pinned(gateway)) { "chat-9" }
            blocking {
                api.call("sendMessage")
                api.call("listSessions")
            }
            assertEquals("chat-9", gateway.actionsNamed("sendMessage").single().sessionId)
            assertNull(gateway.actionsNamed("listSessions").single().sessionId)
            assertTrue(Contracts.lanes.isSessionScoped("sendMessage"))
            assertTrue(!Contracts.lanes.isSessionScoped("listSessions"))
        }
    }

    @Test
    fun `a reply carries its result and an error carries its code`() {
        FakeGateway().start().use { gateway ->
            gateway.onAction("peekSession") { GatewayReply.Ok(buildJsonObject { put("title", "Hello") }) }
            gateway.onAction("switchSession") { GatewayReply.Error(400, 4001, "no such chat") }
            val api = actions(gateway, pinned(gateway))
            val ok = blocking { api.call("peekSession") }
            val failed = blocking { api.call("switchSession") }
            assertIs<ActionReply.Answered>(ok)
            assertEquals(JsonPrimitive("Hello"), (ok.result as kotlinx.serialization.json.JsonObject)["title"])
            assertIs<ActionReply.Answered>(failed)
            assertEquals(4001, failed.error?.code)
        }
    }

    @Test
    fun `sendMessage retries once with the same clientMessageId when the first answer was cut`() {
        FakeGateway().start().use { gateway ->
            val tries = AtomicInteger()
            gateway.onAction("sendMessage") { if (tries.getAndIncrement() == 0) GatewayReply.Truncated() else GatewayReply.Ok() }
            val sent = blocking { actions(gateway, pinned(gateway)) { "chat-1" }.sendMessage("hi", clientMessageId = "cm-1") }
            assertEquals(SendResult.Sent, sent)
            val calls = gateway.actionsNamed("sendMessage")
            assertEquals(2, calls.size)
            assertEquals(listOf("cm-1", "cm-1"), calls.map { (it.params["clientMessageId"] as JsonPrimitive).content })
        }
    }

    @Test
    fun `sendMessage retries only once`() {
        FakeGateway().start().use { gateway ->
            gateway.onAction("sendMessage") { GatewayReply.Truncated() }
            val sent = blocking { actions(gateway, pinned(gateway)) { "chat-1" }.sendMessage("hi") }
            assertIs<SendResult.Rejected>(sent)
            assertEquals(2, gateway.actionsNamed("sendMessage").size)
        }
    }

    @Test
    fun `sendMessage does not retry an answer the computer gave`() {
        FakeGateway().start().use { gateway ->
            gateway.onAction("sendMessage") { GatewayReply.Error(409, 409, "A run is active") }
            val sent = blocking { actions(gateway, pinned(gateway)) { "chat-1" }.sendMessage("hi") }
            assertIs<SendResult.Rejected>(sent)
            assertEquals(1, gateway.actionsNamed("sendMessage").size)
        }
    }

    @Test
    fun `a chat the runtime released is focused again and the action retried once, for the chat on screen`() {
        FakeGateway().start().use { gateway ->
            val tries = AtomicInteger()
            gateway.onAction("sendMessage") {
                if (tries.getAndIncrement() == 0) GatewayReply.Error(400, 400, "Session chat-1 is not open in this runtime") else GatewayReply.Ok()
            }
            val sent = blocking { actions(gateway, pinned(gateway)) { "chat-1" }.sendMessage("hi") }
            assertEquals(SendResult.Sent, sent)
            assertEquals(listOf("sendMessage", "switchSession", "sendMessage"), gateway.actions.map { it.method })
        }
    }

    @Test
    fun `the error's reason names a chat that is not open, before its words`() {
        FakeGateway().start().use { gateway ->
            val tries = AtomicInteger()
            gateway.onAction("sendMessage") {
                if (tries.getAndIncrement() == 0) {
                    GatewayReply.Raw(404, """{"error":{"code":404,"message":"reworded","reason":"session_not_open"}}""")
                } else {
                    GatewayReply.Ok()
                }
            }
            gateway.onAction("cancel") {
                GatewayReply.Raw(404, """{"error":{"code":404,"message":"Session chat-1 is not open in this runtime","reason":"unknown_action"}}""")
            }
            val api = actions(gateway, pinned(gateway)) { "chat-1" }
            blocking {
                assertEquals(SendResult.Sent, api.sendMessage("hi"))
                api.call("cancel")
            }
            assertEquals(1, gateway.actionsNamed("switchSession").size)
            assertEquals(1, gateway.actionsNamed("cancel").size)
        }
    }

    @Test
    fun `a chat that is not on screen is not pulled into focus`() {
        FakeGateway().start().use { gateway ->
            gateway.onAction("sendMessage") { GatewayReply.Error(400, 400, "Session chat-2 is not open in this runtime") }
            val api = actions(gateway, pinned(gateway)) { "chat-1" }
            blocking { api.call("sendMessage", sessionId = "chat-2") }
            assertEquals(listOf("sendMessage"), gateway.actions.map { it.method })
        }
    }

    @Test
    fun `a send to a chat the computer does not have is reported as such`() {
        FakeGateway().start().use { gateway ->
            gateway.onAction("sendMessage") { GatewayReply.Error(404, 404, "Session chat-2 is not open in this runtime") }
            val sent = blocking { actions(gateway, pinned(gateway)) { "chat-1" }.sendMessage("hi", sessionId = "chat-2") }
            assertIs<SendResult.Rejected>(sent)
            assertEquals(SendResult.CHAT_GONE_CODE, sent.code)
        }
    }

    @Test
    fun `stop is answered while uploads hang on the main lane`() {
        FakeGateway().start().use { gateway ->
            gateway.onAction("uploadAttachment") { GatewayReply.Hang(20_000) }
            val config = PinnedHttpConfig(mainMaxPerHost = 2)
            val http = pinned(gateway, config = config)
            val api: CompanionActions = actions(gateway, http)
            blocking {
                val uploads = List(3) { async { api.call("uploadAttachment") } }
                assertTrue(gateway.await { gateway.actionsNamed("uploadAttachment").size >= 2 }, "two uploads occupy the main lane")
                val stop = api.call("cancel")
                assertIs<ActionReply.Answered>(stop)
                assertTrue(stop.isOk)
                assertEquals(2, gateway.actionsNamed("uploadAttachment").size, "the third upload is still queued behind the lane limit")
                http.close()
                uploads.awaitAll()
            }
            assertTrue(Contracts.lanes.isControlLane("cancel"))
        }
    }

    @Test
    fun `a control method on the main lane would have waited behind the uploads`() {
        FakeGateway().start().use { gateway ->
            gateway.onAction("uploadAttachment") { GatewayReply.Hang(20_000) }
            val http = pinned(gateway, config = PinnedHttpConfig(mainMaxPerHost = 2))
            blocking {
                val uploads = List(2) { async { actions(gateway, http).call("uploadAttachment") } }
                assertTrue(gateway.await { gateway.actionsNamed("uploadAttachment").size >= 2 })
                val queued = async { actions(gateway, http).call("listSessions") }
                kotlinx.coroutines.delay(300)
                assertTrue(queued.isActive, "a main-lane call is held back by the full lane, which is why cancel has its own")
                http.close()
                uploads.awaitAll()
                assertIs<ActionReply.NoAnswer>(queued.await())
            }
        }
    }
}
