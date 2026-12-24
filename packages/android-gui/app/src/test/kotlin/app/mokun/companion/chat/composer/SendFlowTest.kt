package app.mokun.companion.chat.composer

import app.mokun.client.api.SendResult
import app.mokun.client.wire.ApprovalMode
import app.mokun.client.wire.SessionSummary
import app.mokun.testing.GatewayReply
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

class SendFlowTest {
    private fun refusal(reason: String, missing: List<String> = emptyList()) = GatewayReply.Ok(
        buildJsonObject {
            put("success", false)
            put("reason", reason)
            if (missing.isNotEmpty()) put("missing", buildJsonArray { missing.forEach { add(JsonPrimitive(it)) } })
        },
    )

    @Test
    fun `a send whose answer is lost is sent again with the same id and arrives once`() = blocking {
        ChatRig().use { rig ->
            var calls = 0
            rig.gateway.onAction("sendMessage") { if (++calls == 1) GatewayReply.Truncated() else GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            val model = rig.composer()
            model.state.setText("hello there")
            model.submit()
            eventually("both sends reached the computer") { rig.gateway.actionsNamed("sendMessage").size == 2 }
            val ids = rig.gateway.actionsNamed("sendMessage").map { it.params["clientMessageId"].toString() }
            assertEquals(ids[0], ids[1])
            assertEquals("", model.state.text())
            assertNull(model.state.notice.value)
            assertEquals("chat-1", rig.gateway.actionsNamed("sendMessage")[0].sessionId)
        }
    }

    @Test
    fun `a send that never gets an answer brings the text back and sends under the same id next time`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("sendMessage") { GatewayReply.Truncated() }
            val model = rig.composer()
            model.state.setText("keep me")
            model.submit()
            eventually("the text came back") { model.state.text() == "keep me" && model.state.notice.value != null }
            assertEquals(ComposerNotice.NoAnswer, model.state.notice.value)
            val first = rig.gateway.actionsNamed("sendMessage").map { it.params["clientMessageId"].toString() }.toSet()
            assertEquals(1, first.size)
            model.submit()
            eventually("the second send went out") { rig.gateway.actionsNamed("sendMessage").size == 4 }
            assertEquals(first, rig.gateway.actionsNamed("sendMessage").map { it.params["clientMessageId"].toString() }.toSet())
        }
    }

    @Test
    fun `a refusal restores the text beside what was typed meanwhile and says the reason`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("sendMessage") { refusal("busy elsewhere") }
            val model = rig.composer()
            model.state.setText("first words")
            model.submit()
            eventually("the refusal came back") { model.state.notice.value is ComposerNotice.HostSaid }
            assertEquals(ComposerNotice.HostSaid("busy elsewhere"), model.state.notice.value)
            assertTrue("first words" in model.state.text())
        }
    }

    @Test
    fun `a chip the computer lost falls out and the others stay`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("attach") { call ->
                val name = (call.params["filename"] as JsonPrimitive).content
                GatewayReply.Ok(buildJsonObject { put("success", true); put("attachment", buildJsonObject { put("id", "att-$name"); put("label", name); put("kind", "document") }) })
            }
            rig.gateway.onAction("sendMessage") { refusal("gone", missing = listOf("att-a.txt")) }
            val model = rig.composer()
            model.documents(listOf(FakeItem("a.txt"), FakeItem("b.txt"))).join()
            assertEquals(listOf("att-a.txt", "att-b.txt"), model.state.chips.value.map { it.id })
            model.state.setText("see files")
            model.submit()
            eventually("only b stays") { model.state.chips.value.map { it.id } == listOf("att-b.txt") }
            val sent = rig.gateway.actionsNamed("sendMessage").single().params["attachments"] as JsonArray
            assertEquals(listOf("att-a.txt", "att-b.txt"), sent.map { (it as JsonPrimitive).content })
        }
    }

    @Test
    fun `stop reaches the computer while an upload is still running`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("attach") { GatewayReply.Hang(20_000) }
            val model = rig.composer()
            model.documents(listOf(FakeItem("big.bin")))
            eventually("the upload started") { rig.gateway.actionsNamed("attach").isNotEmpty() }
            assertTrue(model.ui.value.uploading || model.state.uploads.value > 0)
            assertEquals(false, model.ui.value.canSubmit)
            model.stop()
            eventually("the stop arrived") { rig.gateway.actionsNamed("cancel").isNotEmpty() }
            assertEquals("chat-1", rig.gateway.actionsNamed("cancel").single().sessionId)
        }
    }

    @Test
    fun `the model and mode picked on a draft are set on its chat before the message is sent`() = blocking {
        ChatRig(sessionId = null, draft = DraftSpec()).use { rig ->
            rig.gateway.onAction("createSession") { GatewayReply.Ok(buildJsonObject { put("sessionId", "made-1") }) }
            for (method in listOf("setModel", "setApprovalMode", "sendMessage")) rig.gateway.onAction(method) { GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            val model = rig.composer()
            model.setModel(ModelRow("p-small", "local", "small", active = false, pause = null))
            model.setMode(ApprovalMode.Plan)
            eventually("shown") { model.plus.value.modelLabel == "small" && model.plus.value.approvalMode == ApprovalMode.Plan }
            assertTrue(rig.gateway.actionsNamed("setModel").isEmpty())
            model.state.setText("start here")
            model.submit()
            eventually("sent") { rig.gateway.actionsNamed("sendMessage").isNotEmpty() }
            val order = rig.gateway.actions.filter { it.method in setOf("createSession", "setModel", "setApprovalMode", "sendMessage") }
            assertEquals(listOf("createSession", "setModel", "setApprovalMode", "sendMessage"), order.map { it.method })
            assertEquals(listOf("made-1", "made-1", "made-1"), order.drop(1).map { it.sessionId })
        }
    }

    @Test
    fun `the open sheet follows a change the computer answers with`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("setApprovalMode") { GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            val model = rig.composer()
            model.openPlus()
            val sheet = rig.scope.launch { model.followPlus() }
            model.setMode(ApprovalMode.Ask)
            eventually("sent") { rig.gateway.actionsNamed("setApprovalMode").isNotEmpty() }
            assertEquals(ApprovalMode.AcceptEdits, model.plus.value.approvalMode)
            rig.set { copy(approvalMode = ApprovalMode.Ask) }
            eventually("the mark moved") { model.plus.value.approvalMode == ApprovalMode.Ask }
            sheet.cancel()
        }
    }

    @Test
    fun `talking in a draft makes its chat without a message`() = blocking {
        ChatRig(sessionId = null, draft = DraftSpec()).use { rig ->
            rig.gateway.onAction("createSession") { GatewayReply.Ok(buildJsonObject { put("sessionId", "made-1") }) }
            val model = rig.composer()
            var adopted: SessionSummary? = null
            var talkIn: String? = null
            model.adopt = { adopted = it }
            model.talk { talkIn = it }
            eventually("talking") { talkIn != null }
            assertEquals("made-1", talkIn)
            assertEquals("made-1", adopted?.id)
            assertTrue(rig.gateway.actionsNamed("sendMessage").isEmpty())
        }
    }

    @Test
    fun `a draft chat is created, its files uploaded and the message sent in that order, then adopted`() = blocking {
        ChatRig(sessionId = null, draft = DraftSpec()).use { rig ->
            rig.gateway.onAction("createSession") { GatewayReply.Ok(buildJsonObject { put("sessionId", "made-1") }) }
            rig.gateway.onAction("attach") { GatewayReply.Ok(buildJsonObject { put("success", true); put("id", "up-1") }) }
            rig.gateway.onAction("sendMessage") { GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            val model = rig.composer()
            var adopted: SessionSummary? = null
            model.adopt = { adopted = it }
            model.documents(listOf(FakeItem("note.txt"))).join()
            assertEquals(1, model.state.files.value.size)
            assertTrue(rig.gateway.actionsNamed("attach").isEmpty())
            model.state.setText("start here")
            model.submit()
            eventually("adopted") { adopted != null }
            assertEquals("made-1", adopted?.id)
            val order = rig.gateway.actions.map { it.method }.filter { it in setOf("createSession", "attach", "sendMessage") }
            assertEquals(listOf("createSession", "attach", "sendMessage"), order)
            assertEquals("made-1", rig.gateway.actionsNamed("sendMessage").single().sessionId)
            assertEquals("", model.state.text())
        }
    }

    @Test
    fun `a draft whose chat was made keeps it, so a retried send does not make a second one`() = blocking {
        ChatRig(sessionId = null, draft = DraftSpec()).use { rig ->
            rig.gateway.onAction("createSession") { GatewayReply.Ok(buildJsonObject { put("sessionId", "made-1") }) }
            var sends = 0
            rig.gateway.onAction("sendMessage") { if (++sends <= 2) GatewayReply.Truncated() else GatewayReply.Ok(buildJsonObject { put("success", true) }) }
            val model = rig.composer()
            var adopted: SessionSummary? = null
            model.adopt = { adopted = it }
            model.state.setText("again")
            model.submit()
            eventually("text restored") { model.state.text() == "again" && !model.state.sending.value }
            model.submit()
            eventually("adopted") { adopted != null }
            assertEquals(1, rig.gateway.actionsNamed("createSession").size)
        }
    }

    @Test
    fun `an unreachable computer keeps a plain text in the outbox instead of failing`() = blocking {
        ChatRig().use { rig ->
            val kept = mutableListOf<Triple<String, String, String>>()
            rig.gateway.onAction("sendMessage") { GatewayReply.Truncated() }
            val model = rig.composer(outbox = ComposerOutbox { text, session, id -> kept += Triple(text, session, id); true })
            model.state.setText("later")
            model.submit()
            eventually("queued") { kept.isNotEmpty() }
            assertEquals("chat-1", kept.single().second)
            assertEquals("", model.state.text())
        }
    }

    @Test
    fun `in a chat whose folder is away a send with a file says so, although the computer answers`() = blocking {
        ChatRig().use { rig ->
            val link = ChatLink.fixed(rig.actions, rig.state, rig.connection, folderAway = { true })
            val model = ComposerModel(rig.scope, link, rig.deps())
            model.state.chips.value = listOf(AttachmentChip("c1", "x.txt"))
            model.state.setText("hi")
            model.submit()
            assertEquals(ComposerNotice.FolderAway, model.state.notice.value)
            assertEquals("hi", model.state.text())
            assertTrue(rig.gateway.actionsNamed("sendMessage").isEmpty())
        }
    }

    @Test
    fun `without a connection a send with a file is refused with a notice and keeps everything`() = blocking {
        ChatRig().use { rig ->
            val model = rig.composer()
            rig.connection.value = app.mokun.client.connection.ConnectionState.Idle
            model.state.chips.value = listOf(AttachmentChip("c1", "x.txt"))
            model.state.setText("hi")
            model.submit()
            assertEquals(ComposerNotice.NeedsConnection, model.state.notice.value)
            assertEquals("hi", model.state.text())
            assertTrue(rig.gateway.actionsNamed("sendMessage").isEmpty())
            rig.connection.value = app.mokun.client.connection.ConnectionState.Connected
            eventually("the notice left with its reason") { model.state.notice.value == null }
        }
    }

    @Test
    fun `editing sends the edit call and a rejected edit reopens the edit`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("editUserMessage") { refusal("not editable") }
            val model = rig.composer()
            model.requestEdit("m-7", "old words")
            model.state.setText("new words")
            model.submit()
            eventually("edit refused") { model.state.notice.value is ComposerNotice.HostSaid }
            val call = rig.gateway.actionsNamed("editUserMessage").single()
            assertEquals("m-7", (call.params["messageId"] as JsonPrimitive).content)
            assertEquals("m-7", model.state.editing.value)
            assertNotNull(model.state.text())
            assertTrue(rig.gateway.actionsNamed("sendMessage").isEmpty())
        }
    }

    @Test
    fun `a rejection result of the client is what the model words`() {
        assertEquals(ComposerNotice.NoAnswer, noticeOf(SendResult.Rejected(SendResult.UNREACHABLE_CODE, null)))
        assertEquals(ComposerNotice.HostSaid("because"), noticeOf(SendResult.Rejected("x", "because")))
        assertEquals(ComposerNotice.Refused("odd"), noticeOf(SendResult.Rejected("odd", null)))
    }
}
