package app.mokun.companion.chat.composer

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.delay
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

class ComposerDraftTest {
    @Test
    fun `typed text is saved per chat and comes back in a new model`() = blocking {
        ChatRig().use { rig ->
            val first = rig.composer()
            eventually("restored") { true }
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
            eventually("sent") { rig.gateway.actionsNamed("sendMessage").isNotEmpty() }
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
