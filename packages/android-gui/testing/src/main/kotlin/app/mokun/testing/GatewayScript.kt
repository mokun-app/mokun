package app.mokun.testing

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** One action the gateway received, already unwrapped from its envelope. */
public class ActionCall(
    public val id: String?,
    public val method: String,
    public val params: JsonObject,
    /** The envelope's `sessionId`; null when the client sent none. */
    public val sessionId: String?,
    /** The request's headers by lower-case name; the token is kept so a test can assert on where it appears. */
    public val headers: Map<String, String>,
)

/** What the scripted gateway answers to an action or a route. */
public sealed interface GatewayReply {
    /** `200 {"result": ...}`. */
    public data class Ok(val result: JsonElement = JsonPrimitive("ok")) : GatewayReply

    /** The gateway's error shape: `{"error": {"code": <number>, "message"}}` at [status]. */
    public data class Error(val status: Int, val code: Int = status, val message: String = "failed") : GatewayReply

    /** A bare status with an optional raw body, for answers the contract does not shape (`401`, `429`, `503 {"error":"runtime_not_running"}`). */
    public data class Raw(val status: Int, val body: String = "", val headers: Map<String, String> = emptyMap()) : GatewayReply

    /** The head of a `200` body, then the connection closes before it ends. */
    public data class Truncated(val partialBody: String = """{"result":{"id":"""") : GatewayReply

    /** No answer for [forMillis]: an upload that never finishes. */
    public data class Hang(val forMillis: Long = 60_000) : GatewayReply
}

/** Builders for the frames the state socket carries. */
public object GatewayFrames {
    public fun state(rev: Int?, data: JsonObject): String = buildJsonObject {
        put("type", "state")
        rev?.let { put("rev", it) }
        put("data", data)
    }.toString()

    public fun patch(rev: Int, baseRev: Int, data: JsonObject, sessionId: String? = null): String = buildJsonObject {
        put("type", "statePatch")
        put("rev", rev)
        put("baseRev", baseRev)
        sessionId?.let { put("sessionId", it) }
        put("data", data)
    }.toString()

    public const val SESSION_LIST_UPDATED: String = """{"type":"sessionListUpdated"}"""
    public const val PONG: String = """{"type":"pong"}"""
}
