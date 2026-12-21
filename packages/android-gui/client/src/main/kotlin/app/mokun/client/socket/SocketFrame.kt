package app.mokun.client.socket

import app.mokun.client.wire.Wire
import app.mokun.kit.stream.StatePatchStamp
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

/** One frame of the state socket, as the client reads it. Kinds a newer host adds are [Ignored]. */
public sealed interface SocketFrame {
    /** A full snapshot: the new baseline. */
    public class State(public val data: JsonObject, public val rev: Int?) : SocketFrame

    /** A diff against the frame before it, with the revision stamp that says whether it lines up. */
    public class Patch(public val data: JsonObject, public val stamp: StatePatchStamp) : SocketFrame

    /** The chat list changed on the computer; refresh it beside the socket. */
    public data object SessionListUpdated : SocketFrame

    /** The runtime reported an error of its own; kept raw, shown by whoever owns the surface. */
    public class RuntimeError(public val data: JsonElement?) : SocketFrame

    public data object Pong : SocketFrame

    public data object Ignored : SocketFrame

    public companion object {
        /** Reads one text frame; anything unreadable is [Ignored], never a failure of the connection. */
        public fun parse(text: String): SocketFrame {
            val envelope = Wire.objectOf(text) ?: return Ignored
            val type = (envelope["type"] as? JsonPrimitive)?.contentOrNull
            val data = (envelope["data"] as? JsonObject)
            return when (type) {
                "state" -> data?.let { State(it, integer(envelope["rev"])) } ?: Ignored
                "statePatch" -> data?.let { Patch(it, stamp(envelope)) } ?: Ignored
                "sessionListUpdated" -> SessionListUpdated
                "runtimeError" -> RuntimeError(envelope["data"]?.takeUnless { it is JsonNull })
                "pong" -> Pong
                else -> Ignored
            }
        }

        /** The envelope fields `rev`, `baseRev`, `sessionId`; a revision that is not an integer is none. */
        public fun stamp(envelope: JsonObject): StatePatchStamp = StatePatchStamp(
            rev = integer(envelope["rev"]),
            baseRev = integer(envelope["baseRev"]),
            sessionId = (envelope["sessionId"] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull,
        )

        private fun integer(element: JsonElement?): Int? = (element as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
    }
}
