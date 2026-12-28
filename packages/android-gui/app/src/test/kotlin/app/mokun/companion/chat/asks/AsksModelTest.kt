package app.mokun.companion.chat.asks

import app.mokun.companion.chat.composer.ChatLink
import app.mokun.client.wire.CompanionState
import app.mokun.companion.chat.composer.ChatRig
import app.mokun.companion.chat.composer.blocking
import app.mokun.companion.chat.composer.eventually
import app.mokun.kit.asks.UserInputMove
import app.mokun.kit.asks.UserInputSubmission
import app.mokun.testing.GatewayReply
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

internal fun permission(
    id: String? = "call-1",
    level: String? = null,
    warning: String? = null,
    dry: Boolean = false,
    options: List<JsonObject> = emptyList(),
    command: String = "rm -rf build && make",
    diff: String? = null,
): JsonObject = buildJsonObject {
    id?.let { put("toolCallId", it) }
    put("toolName", "shell")
    put("reason", "Run a command")
    level?.let { put("safetyLevel", it) }
    warning?.let { put("safetyWarning", it) }
    if (dry) put("dryRun", buildJsonObject { put("hint", "reads") })
    put("presentation", buildJsonObject {
        put("title", "Run this command?")
        put("subtitle", "Terminal")
        put("preview", command)
        diff?.let { put("diff", it) }
        put("alwaysLabel", "Always")
        put("alwaysOptions", buildJsonArray { options.forEach { add(it) } })
    })
}

internal fun option(id: String, kind: String, value: String, vararg values: String): JsonObject = buildJsonObject {
    put("id", id)
    put("kind", kind)
    put("label", "Always $value")
    put("help", "help")
    put("value", value)
    if (values.isNotEmpty()) put("values", buildJsonArray { values.forEach { add(JsonPrimitive(it)) } })
}

internal fun ok() = GatewayReply.Ok(buildJsonObject { put("success", true) })

class AsksModelTest {
    @Test
    fun `an approval answered twice reaches the computer once`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolvePermission") { GatewayReply.Hang(400) }
            rig.withPending(permission())
            val model = AsksModel(rig.scope, rig.link)
            eventually("card shown") { model.ui.value.permission != null }
            model.decide(ApprovalDecision.AllowOnce)
            model.decide(ApprovalDecision.AllowOnce)
            model.decide(ApprovalDecision.Deny)
            delay(600)
            assertEquals(1, rig.gateway.actionsNamed("resolvePermission").size)
        }
    }

    @Test
    fun `after it was answered the card is gone and a late tap sends nothing`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolvePermission") { ok() }
            rig.withPending(permission())
            val model = AsksModel(rig.scope, rig.link)
            eventually("card shown") { model.ui.value.permission != null }
            model.decide(ApprovalDecision.AllowOnce)
            eventually("card gone") { model.ui.value.permission == null && !model.ui.value.busy }
            model.decide(ApprovalDecision.AllowOnce)
            delay(200)
            assertEquals(1, rig.gateway.actionsNamed("resolvePermission").size)
            val call = rig.gateway.actionsNamed("resolvePermission").single()
            assertEquals(JsonPrimitive(true), call.params["allowed"])
            assertEquals("call-1", (call.params["toolCallId"] as JsonPrimitive).content)
            assertEquals("chat-1", call.sessionId)
        }
    }

    @Test
    fun `an answer the other client got to first is shown as answered elsewhere`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolvePermission") { GatewayReply.Ok(buildJsonObject { put("success", false); put("error", "stale_ask") }) }
            rig.withPending(permission())
            val model = AsksModel(rig.scope, rig.link)
            eventually("card shown") { model.ui.value.permission != null }
            model.decide(ApprovalDecision.Deny)
            eventually("notice") { model.ui.value.notice == AsksNotice.AnsweredElsewhere }
            assertEquals(JsonPrimitive(false), rig.gateway.actionsNamed("resolvePermission").single().params["allowed"])
        }
    }

    @Test
    fun `a failed answer leaves the card in place so it can be tried again`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolvePermission") { GatewayReply.Ok(buildJsonObject { put("success", false); put("reason", "denied_by_policy") }) }
            rig.withPending(permission())
            val model = AsksModel(rig.scope, rig.link)
            eventually("card shown") { model.ui.value.permission != null }
            model.decide(ApprovalDecision.AllowOnce)
            eventually("notice") { model.ui.value.notice == AsksNotice.Failed("denied_by_policy") }
            assertTrue(model.ui.value.permission != null)
        }
    }

    @Test
    fun `an ask of another chat is not shown and cannot be answered here`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolvePermission") { ok() }
            rig.withPending(permission())
            val model = AsksModel(rig.scope, rig.link)
            eventually("card shown") { model.ui.value.permission != null }
            rig.set { copy(sessionId = "chat-2") }
            eventually("card hidden") { model.ui.value.permission == null }
            model.decide(ApprovalDecision.AllowOnce)
            delay(200)
            assertTrue(rig.gateway.actionsNamed("resolvePermission").isEmpty())
        }
    }

    @Test
    fun `switching the chat while an answer is on its way does not move it to the other chat`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolvePermission") { GatewayReply.Hang(300) }
            rig.withPending(permission())
            val model = AsksModel(rig.scope, rig.link)
            eventually("card shown") { model.ui.value.permission != null }
            model.decide(ApprovalDecision.AllowOnce)
            rig.set { copy(sessionId = "chat-2") }
            eventually("it arrived") { rig.gateway.actionsNamed("resolvePermission").isNotEmpty() }
            assertEquals("chat-1", rig.gateway.actionsNamed("resolvePermission").single().sessionId)
        }
    }

    @Test
    fun `a call the phone cannot read is never allowed, only denied`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolvePermission") { ok() }
            rig.withPending(permission(level = "telepathy"))
            val model = AsksModel(rig.scope, rig.link)
            eventually("card shown") { model.ui.value.permission != null }
            assertEquals(AskKind.Unknown, model.ui.value.permission?.kind)
            model.decide(ApprovalDecision.AllowOnce)
            model.decide(ApprovalDecision.Allow(RememberOption("x", RememberKind.Rule, "x", "", "rule", emptyList())))
            delay(200)
            assertTrue(rig.gateway.actionsNamed("resolvePermission").isEmpty())
            model.decide(ApprovalDecision.Deny)
            eventually("denied") { rig.gateway.actionsNamed("resolvePermission").size == 1 }
            assertEquals(JsonPrimitive(false), rig.gateway.actionsNamed("resolvePermission").single().params["allowed"])
        }
    }

    @Test
    fun `a secret write offers no allow and an ask without a call id is unknown`() {
        assertEquals(AskKind.Refused, PermissionAsk.of(permission(level = "secret_write", warning = "writes a key"))?.kind)
        assertEquals(false, PermissionAsk.of(permission(level = "secret_write"))?.canAllow)
        assertEquals(AskKind.Unknown, PermissionAsk.of(permission(id = null))?.kind)
        assertEquals(AskKind.DryRun, PermissionAsk.of(permission(dry = true))?.kind)
        assertEquals(AskKind.Command, PermissionAsk.of(permission(level = "destructive", warning = "deletes files"))?.kind)
    }

    @Test
    fun `the runtime's flags decide what may be answered, the raw level only without them`() {
        fun ask(level: String?, id: String? = "call-1", vararg flags: Pair<String, Boolean>): PermissionAsk {
            val raw = permission(id = id, level = level)
            val card = JsonObject((raw["presentation"] as JsonObject) + flags.associate { it.first to JsonPrimitive(it.second) })
            return PermissionAsk.of(JsonObject(raw + ("presentation" to card)))!!
        }
        val refused = ask(null, flags = arrayOf("canAllow" to false, "refused" to true, "flagged" to true))
        assertEquals(AskKind.Refused, refused.kind)
        assertEquals(false, refused.canAllow)
        assertEquals(true, refused.isFlagged)
        val allowed = ask("telepathy", flags = arrayOf("canAllow" to true, "refused" to false, "flagged" to false))
        assertEquals(AskKind.Command, allowed.kind)
        assertEquals(true, allowed.canAllow)
        assertEquals(false, ask(null, flags = arrayOf("canAllow" to false, "refused" to false)).canAllow)
        assertEquals(AskKind.Unknown, ask(null, id = null, flags = arrayOf("canAllow" to true, "refused" to false)).kind)
    }

    @Test
    fun `a prefix is saved before the ask is allowed and a refused save says allowed once`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("addAllowedCommands") { GatewayReply.Ok(buildJsonObject { put("success", false) }) }
            rig.gateway.onAction("resolvePermission") { ok() }
            rig.withPending(permission(options = listOf(option("p", "prefix", "git", "git", "git status"))))
            val model = AsksModel(rig.scope, rig.link)
            eventually("card shown") { model.ui.value.permission != null }
            model.decide(ApprovalDecision.Allow(model.ui.value.permission!!.card!!.options.single()))
            eventually("notice") { model.ui.value.notice == AsksNotice.AllowedOnlyOnce }
            assertEquals(listOf("addAllowedCommands", "resolvePermission"), rig.gateway.actions.map { it.method }.filter { it != "getSettings" })
            assertEquals(
                listOf("git", "git status"),
                (rig.gateway.actionsNamed("addAllowedCommands").single().params["prefixes"] as kotlinx.serialization.json.JsonArray).map { (it as JsonPrimitive).content },
            )
        }
    }

    @Test
    fun `a remembered command carries how far it reaches`() {
        val option = RememberOption("prefix", RememberKind.Prefix, "In this project: npm test", "", "npm test", emptyList(), "project")
        val params = Resolver.commandParams(option, "c1")
        assertEquals(JsonPrimitive("project"), params["scope"])
        assertEquals(JsonPrimitive("c1"), params["toolCallId"])
        assertEquals(setOf("prefixes"), Resolver.commandParams(option.copy(scope = null), "c1").keys)
    }

    @Test
    fun `a remembered rule and folder ride on the answer itself`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolvePermission") { ok() }
            rig.withPending(permission(options = listOf(option("r", "rule", "session-shell:ls"), option("f", "path", "Docs"))))
            val model = AsksModel(rig.scope, rig.link)
            eventually("card shown") { model.ui.value.permission != null }
            val options = model.ui.value.permission!!.card!!.options
            model.decide(ApprovalDecision.Allow(options[0]))
            eventually("first answer") { rig.gateway.actionsNamed("resolvePermission").size == 1 }
            assertEquals("session-shell:ls", (rig.gateway.actionsNamed("resolvePermission")[0].params["rememberRule"] as JsonPrimitive).content)
            assertNull(rig.gateway.actionsNamed("resolvePermission")[0].params["rememberPathPrefix"])
        }
    }

    @Test
    fun `a denial never carries a remember choice`() {
        assertNull(Resolver.paramsOf(allowed = false, id = "c", rememberKey = "rememberRule", rememberValue = "x")["rememberRule"])
        assertEquals(JsonPrimitive("x"), Resolver.paramsOf(allowed = true, id = "c", rememberKey = "rememberRule", rememberValue = "x")["rememberRule"])
    }

    @Test
    fun `a question is hidden while an approval waits and shown after it`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolvePermission") { ok() }
            rig.withPending(permission(), buildJsonObject { put("id", "q-1"); put("question", "Which one?") })
            val model = AsksModel(rig.scope, rig.link)
            eventually("approval shown") { model.ui.value.permission != null }
            assertNull(model.ui.value.input)
            rig.withPending(null, buildJsonObject { put("id", "q-1"); put("question", "Which one?") })
            eventually("question shown") { model.ui.value.input?.question == "Which one?" }
        }
    }

    @Test
    fun `an answer to a question names the step move and the computer's id`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolveUserInput") { ok() }
            val question = buildJsonObject { put("id", "q-1"); put("question", "Pick"); put("stepIndex", 0); put("stepCount", 2) }
            rig.withPending(null, question)
            val model = AsksModel(rig.scope, rig.link)
            eventually("question shown") { model.ui.value.input != null }
            model.answerInput(UserInputSubmission("Red", optionId = "r"), UserInputMove.NEXT)
            eventually("sent") { rig.gateway.actionsNamed("resolveUserInput").isNotEmpty() }
            val params = rig.gateway.actionsNamed("resolveUserInput").single().params
            assertEquals("q-1", (params["id"] as JsonPrimitive).content)
            assertEquals("next", (params["then"] as JsonPrimitive).content)
            assertEquals("r", (params["optionId"] as JsonPrimitive).content)
            assertEquals(JsonPrimitive(false), params["cancelled"])
            eventually("not stuck") { !model.ui.value.busy }
            assertEquals(AsksNotice.InputNotReached, model.ui.value.notice)
        }
    }

    @Test
    fun `an answer that went through is not called lost while the stream still shows the question`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolveUserInput") { ok() }
            rig.withPending(null, buildJsonObject { put("id", "q-1"); put("question", "Pick") })
            val link = ChatLink.fixed(rig.link.actions, rig.link.state, refresh = { CompanionState(sessionId = "chat-1") })
            val model = AsksModel(rig.scope, link)
            eventually("question shown") { model.ui.value.input != null }
            model.answerInput(UserInputSubmission("Red", optionId = "r"), null)
            eventually("sent") { rig.gateway.actionsNamed("resolveUserInput").isNotEmpty() }
            eventually("done") { !model.ui.value.busy }
            assertNull(model.ui.value.notice)
        }
    }

    @Test
    fun `cancelling a question says so, and going back names no answer`() {
        val cancelled = AsksModel.inputParams("q", null, null, back = false, cancelled = true)
        assertEquals(JsonPrimitive(true), cancelled["cancelled"])
        assertNull(cancelled["answer"])
        val back = AsksModel.inputParams("q", null, null, back = true, cancelled = false)
        assertEquals(JsonPrimitive(true), back["back"])
    }

    @Test
    fun `a plan answer is sent once to its own chat with the feedback`() = blocking {
        ChatRig().use { rig ->
            rig.gateway.onAction("resolvePlanApproval") { GatewayReply.Hang(300) }
            val model = AsksModel(rig.scope, rig.link)
            model.resolvePlan("m-3", approve = false, feedback = "shorter")
            model.resolvePlan("m-3", approve = true, feedback = null)
            eventually("sent") { rig.gateway.actionsNamed("resolvePlanApproval").isNotEmpty() }
            delay(400)
            val calls = rig.gateway.actionsNamed("resolvePlanApproval")
            assertEquals(1, calls.size)
            assertEquals("request_changes", (calls.single().params["decision"] as JsonPrimitive).content)
            assertEquals("shorter", (calls.single().params["feedback"] as JsonPrimitive).content)
            assertEquals("chat-1", calls.single().sessionId)
        }
    }
}
