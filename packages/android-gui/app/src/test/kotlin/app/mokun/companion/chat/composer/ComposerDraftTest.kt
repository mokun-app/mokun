package app.mokun.companion.chat.composer

import app.mokun.testing.GatewayReply
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.delay
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

class ComposerDraftTest {
    @Test
    fun `typed text is saved per chat and comes back in a new model`() = blocking {
        ChatRig().use { rig ->
            val first = rig.composer()
            first.state.setText("a long reply I am still writing")
            first.save()
            val again = rig.composer()
            eventually("text restored") { again.state.text() == "a long reply I am still writing" }
            val other = ChatRig(sessionId = "chat-2")
            other.use {
                val elsewhere = ComposerModel(it.scope, it.link, ComposerDeps(rig.drafts, rig.files, rig.settings, FakeCodec()))
                delay(200)
                assertEquals("", elsewhere.state.text())
            }
        }
    }

    @Test
    fun `the text goes to disk after a pause in typing without anyone asking`() = blocking {
        ChatRig().use { rig ->
            val model = rig.composer()
            eventually("restored") { model.ui.value == model.ui.value }
            delay(100)
            model.state.setText("typing")
            model.typed("typing")
            eventually("saved") { rig.drafts.keys.isNotEmpty() }
            assertEquals("typing", rig.drafts.load(rig.link.hostId, rig.link.chatKey).text)
        }
    }

    @Test
    fun `an incognito chat never writes its text anywhere`() = blocking {
        ChatRig(sessionId = null, draft = DraftSpec(incognito = true)).use { rig ->
            val model = rig.composer()
            delay(100)
            model.state.setText("secret thought")
            model.typed("secret thought")
            model.save()
            delay(700)
            assertTrue(rig.drafts.keys.isEmpty())
        }
    }

    /** The same draft seen again after its choices changed. */
    private fun ChatRig.draftWith(spec: DraftSpec) = ChatLink.fixed(actions, state, connection, null, spec, link.chatKey)

    private fun ChatRig.scriptChats() {
        var made = 0
        gateway.onAction("createSession") { GatewayReply.Ok(buildJsonObject { put("sessionId", "made-${++made}") }) }
    }

    @Test
    fun `turning incognito on keeps the text, forgets the saved copy and creates an incognito chat`() = blocking {
        ChatRig(sessionId = null, draft = DraftSpec()).use { rig ->
            rig.scriptChats()
            rig.gateway.onAction("sendMessage") { GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            val model = rig.composer()
            model.state.setText("between us")
            model.save()
            assertFalse(rig.drafts.keys.isEmpty())
            model.retarget(rig.draftWith(DraftSpec(incognito = true)))
            eventually("the saved copy is gone") { rig.drafts.keys.isEmpty() }
            assertEquals("between us", model.state.text())
            model.submit()
            eventually("sent") { rig.gateway.actionsNamed("sendMessage").isNotEmpty() }
            assertEquals("true", rig.gateway.actionsNamed("createSession").single().params["incognito"].toString())
        }
    }

    @Test
    fun `a project picked on the draft is where its chat is created`() = blocking {
        ChatRig(sessionId = null, draft = DraftSpec()).use { rig ->
            rig.scriptChats()
            rig.gateway.onAction("sendMessage") { GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            val model = rig.composer()
            model.retarget(rig.draftWith(DraftSpec(project = ProjectRef("p-garden", "Garden"))))
            model.state.setText("plan the beds")
            model.submit()
            eventually("sent") { rig.gateway.actionsNamed("sendMessage").isNotEmpty() }
            assertEquals("\"p-garden\"", rig.gateway.actionsNamed("createSession").single().params["chatProjectId"].toString())
        }
    }

    @Test
    fun `a chat made by a failed send is not reused once the choices changed`() = blocking {
        ChatRig(sessionId = null, draft = DraftSpec()).use { rig ->
            rig.scriptChats()
            var sends = 0
            rig.gateway.onAction("sendMessage") { if (++sends <= 2) GatewayReply.Truncated() else GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            val model = rig.composer()
            model.state.setText("again")
            model.submit()
            eventually("text restored") { model.state.text() == "again" && !model.state.sending.value }
            model.retarget(rig.draftWith(DraftSpec(incognito = true)))
            model.submit()
            eventually("sent") { rig.gateway.actionsNamed("sendMessage").size == 3 }
            assertEquals(2, rig.gateway.actionsNamed("createSession").size)
            assertEquals("made-2", rig.gateway.actionsNamed("sendMessage").last().sessionId)
        }
    }

    @Test
    fun `switching a choice off and on again keeps the chat an earlier try made`() = blocking {
        ChatRig(sessionId = null, draft = DraftSpec()).use { rig ->
            rig.scriptChats()
            var sends = 0
            rig.gateway.onAction("sendMessage") { if (++sends <= 2) GatewayReply.Truncated() else GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            val model = rig.composer()
            model.state.setText("again")
            model.submit()
            eventually("text restored") { model.state.text() == "again" && !model.state.sending.value }
            model.retarget(rig.draftWith(DraftSpec(project = ProjectRef("p-garden", "Garden"))))
            model.save()
            assertNull(rig.drafts.load(rig.link.hostId, rig.link.chatKey).createdSessionId)
            model.retarget(rig.draftWith(DraftSpec()))
            model.save()
            assertEquals("made-1", rig.drafts.load(rig.link.hostId, rig.link.chatKey).createdSessionId)
            model.submit()
            eventually("sent") { rig.gateway.actionsNamed("sendMessage").size == 3 }
            assertEquals(1, rig.gateway.actionsNamed("createSession").size)
            assertEquals("made-1", rig.gateway.actionsNamed("sendMessage").last().sessionId)
        }
    }

    /** Long enough that the session ends first. */
    private val HANG_MS = 3_000L

    /** Sends from a composer whose session ends while the answer is still out. */
    private suspend fun ChatRig.sendAndEndSession(text: String) {
        gateway.onAction("sendMessage") { GatewayReply.Hang(HANG_MS) }
        val ending = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        val model = ComposerModel(ending, link, deps())
        model.state.setText(text)
        model.submit()
        eventually("the send is under way") { gateway.actionsNamed("sendMessage").isNotEmpty() }
        model.save()
        ending.cancel()
    }

    @Test
    fun `a message whose send was cut off is in the composer again`() = blocking {
        ChatRig().use { rig ->
            rig.sendAndEndSession("do not lose me")
            assertEquals("do not lose me", rig.drafts.load(rig.link.hostId, rig.link.chatKey).text)
            val back = rig.composer()
            eventually("restored") { back.state.text() == "do not lose me" }
        }
    }

    @Test
    fun `an incognito message whose send was cut off comes back from memory and never reaches the disk`() = blocking {
        ChatRig(sessionId = null, draft = DraftSpec(incognito = true)).use { rig ->
            rig.scriptChats()
            rig.sendAndEndSession("between us")
            assertTrue(rig.drafts.keys.isEmpty())
            val back = rig.composer()
            eventually("restored") { back.state.text() == "between us" }
        }
    }

    @Test
    fun `a sent message leaves no draft behind`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("sendMessage") { app.mokun.testing.GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            val model = rig.composer()
            delay(100)
            model.state.setText("going out")
            model.save()
            assertFalse(rig.drafts.keys.isEmpty())
            model.submit()
            eventually("answered") { rig.gateway.actionsNamed("sendMessage").isNotEmpty() && model.state.unsent.value == null }
            model.save()
            assertTrue(rig.drafts.keys.isEmpty())
        }
    }

    @Test
    fun `a message edit asks before replacing typing and not before an empty field`() = blocking {
        ChatRig().use { rig ->
            val model = rig.composer()
            model.requestEdit("m-1", "old text")
            assertEquals("old text", model.state.text())
            assertEquals(null, model.pendingEdit.value)
            model.cancelEdit()
            model.state.setText("unsent typing")
            model.requestEdit("m-2", "other old text")
            assertEquals(PendingEdit("m-2", "other old text"), model.pendingEdit.value)
            assertEquals("unsent typing", model.state.text())
            model.confirmPendingEdit()
            assertEquals("other old text", model.state.text())
            assertEquals("m-2", model.state.editing.value)
        }
    }

    @Test
    fun `the queue actions name this chat and the computer's item`() = blocking {
        ChatRig().use { rig ->
            val model = rig.composer()
            val row = QueueRow("q1", "q1", "later", false, false, true, true, null)
            model.steer(row)
            model.removeQueued(row)
            model.editQueued(row, "changed")
            model.clearQueue()
            eventually("all four arrived") { rig.gateway.actions.count { it.method in setOf("steerComposerQueue", "clearComposerQueue", "updateComposerQueue") } == 4 }
            assertEquals(setOf("chat-1"), rig.gateway.actions.mapNotNull { it.sessionId }.toSet())
            assertEquals(1, rig.gateway.actionsNamed("steerComposerQueue").size)
            assertEquals(1, rig.gateway.actionsNamed("updateComposerQueue").size)
            val clears = rig.gateway.actionsNamed("clearComposerQueue")
            assertEquals(setOf(true, false), clears.map { it.params.containsKey("id") }.toSet())
        }
    }
}
