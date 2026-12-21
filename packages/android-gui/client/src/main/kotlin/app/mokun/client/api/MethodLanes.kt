package app.mokun.client.api

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/**
 * Which IPC methods name a chat and which ride the control lane. Both lists are tables in
 * `contracts/` that the runtime and every client assert against; the client reads them, it does not
 * keep a copy.
 */
public interface MethodLanes {
    /** Methods that act on one conversation: the envelope names the chat on screen for exactly these. */
    public fun isSessionScoped(method: String): Boolean

    /** Short controls the user waits on, sent over their own connection pool. */
    public fun isControlLane(method: String): Boolean

    public companion object {
        /** Reads `ipc-session-scoped-methods.json` and `ipc-control-lane-methods.json`. */
        public fun fromContracts(sessionScopedJson: String, controlLaneJson: String): MethodLanes =
            TableMethodLanes(methods(sessionScopedJson), methods(controlLaneJson))

        private fun methods(text: String): Set<String> {
            val list = (Json.parseToJsonElement(text) as? JsonObject)?.get("methods") as? JsonArray
            return list.orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.toSet()
        }
    }
}

private class TableMethodLanes(private val scoped: Set<String>, private val control: Set<String>) : MethodLanes {
    override fun isSessionScoped(method: String): Boolean = method in scoped

    override fun isControlLane(method: String): Boolean = method in control
}
