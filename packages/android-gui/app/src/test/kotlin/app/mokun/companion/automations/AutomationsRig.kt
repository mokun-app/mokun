package app.mokun.companion.automations

import app.mokun.client.api.CompanionActions
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.DeviceToken
import app.mokun.client.net.PinnedHttp
import app.mokun.companion.support.TestContracts
import app.mokun.testing.FakeGateway
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/** Real sockets and TLS against the scripted gateway, so a refusal is a real 403 and a dead computer a real closed port. */
internal class AutomationsRig : AutoCloseable {
    val gateway = FakeGateway().start()
    private val actions = CompanionActions(
        PinnedHttp(gateway.fingerprint, { DeviceToken(FakeGateway.DEFAULT_TOKEN) }, object : ClientHeaders {
            override fun uiLocale() = "en"

            override fun timeZoneId() = "Europe/Berlin"
        }),
        { gateway.baseUrl },
        TestContracts.assets.lanes,
        { null },
    )
    var refreshes = 0
    val calls = AgentsCalls(AgentsLine.over(actions)) { refreshes++ }

    /** The computer takes these methods and says so. */
    fun accepting(vararg methods: String): AutomationsRig = apply {
        methods.forEach { method -> gateway.onAction(method) { app.mokun.testing.GatewayReply.Ok(obj("""{"success":true}""")) } }
    }

    override fun close() = gateway.close()
}

internal fun obj(json: String): JsonObject = Json.parseToJsonElement(json) as JsonObject

/** A computer that answers from a script and remembers what it was asked. */
internal class ScriptedComputer {
    val sent = mutableListOf<Triple<String, JsonObject, String?>>()
    var roster = """[{"name":"digest","title":"Morning digest","source":"project","projectId":"p1","paused":false,"nextRunAt":"2026-12-23T07:30:00Z"},
        {"name":"imported","title":"Shared audit","source":"claude","projectId":"p1","paused":false}]"""
    var inbox = """[{"sessionId":"r1","agent":"digest","title":"Morning digest","status":"completed","startedAt":1766400000000,"endedAt":1766400060000,"unread":true,"hasChat":true},
        {"sessionId":"r2","agent":"digest","title":"Morning digest","status":"failed","startedAt":1766300000000,"endedAt":1766300060000,"problem":true,"hasChat":true,"reasonCodes":["model_unreachable"],"reasonText":"The model cannot be reached."},
        {"sessionId":"r3","agent":"digest","title":"Morning digest","status":"skipped","startedAt":1766200000000,"problem":true,"hasChat":false,"skipCount":3,"reasonCodes":["agent_busy"]}]"""
    var reply: (String, JsonObject) -> AgentsReply? = { _, _ -> null }
    var gate: (suspend (String, JsonObject) -> Unit)? = null

    val line = AgentsLine { method, params, sessionId ->
        sent += Triple(method, params, sessionId)
        gate?.invoke(method, params)
        reply(method, params) ?: when (method) {
            "listAgents" -> ok("""{"success":true,"agents":$roster}""")
            "listAgentInbox" -> ok("""{"success":true,"runs":$inbox}""")
            else -> ok("""{"success":true}""")
        }
    }

    fun ok(json: String): AgentsReply = AgentsReply.Answered(true, obj(json))

    fun methods(): List<String> = sent.map { it.first }
}
