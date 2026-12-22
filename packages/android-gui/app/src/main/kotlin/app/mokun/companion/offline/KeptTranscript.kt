package app.mokun.companion.offline

import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.Todo
import app.mokun.client.wire.Wire
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/**
 * A chat as the computer sent it, kept on the phone: the raw message rows and plan, read back through the
 * same lenient decoding as the live stream (the wire models are read, never written, so the JSON itself is
 * what is kept). [sessionId] sits inside the file because the file name is only a safe form of it.
 */
class KeptTranscript(val sessionId: String, val messages: JsonArray, val todos: JsonArray?, val savedAt: Long = System.currentTimeMillis()) {
    fun toBytes(): ByteArray = JsonObject(
        buildMap {
            put(VERSION_KEY, JsonPrimitive(VERSION))
            put(SAVED_KEY, JsonPrimitive(savedAt))
            put(SESSION_KEY, JsonPrimitive(sessionId))
            put(MESSAGES_KEY, messages)
            todos?.let { put(TODOS_KEY, it) }
        },
    ).toString().toByteArray()

    /** The held state this chat would have had: what the transcript screens read when the computer cannot be reached. */
    fun asState(): CompanionState = CompanionState(
        messages = Wire.rows(ChatMessage.serializer(), messages),
        sessionId = sessionId,
        todos = todos?.let { Wire.rows(Todo.serializer(), it) },
        generating = false,
    )

    companion object {
        private const val VERSION = 1
        private const val VERSION_KEY = "v"
        private const val SAVED_KEY = "savedAt"
        private const val SESSION_KEY = "sessionId"
        private const val MESSAGES_KEY = "messages"
        private const val TODOS_KEY = "todos"

        /** A kept file read back; null when it is damaged, from a newer build, or empty. */
        fun fromBytes(bytes: ByteArray): KeptTranscript? {
            val root = Wire.objectOf(bytes.decodeToString()) ?: return null
            if ((root[VERSION_KEY] as? JsonPrimitive)?.contentOrNull?.toIntOrNull() != VERSION) return null
            val id = (root[SESSION_KEY] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() } ?: return null
            val messages = (root[MESSAGES_KEY] as? JsonArray)?.takeIf { it.isNotEmpty() } ?: return null
            return KeptTranscript(id, messages, root[TODOS_KEY] as? JsonArray, savedAt(root))
        }

        /** What the held state carries of the chat it shows; null while there is nothing to keep. */
        fun of(state: JsonObject): KeptTranscript? {
            val id = (state["sessionId"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() } ?: return null
            val messages = (state[MESSAGES_KEY] as? JsonArray)?.takeIf { it.isNotEmpty() } ?: return null
            return KeptTranscript(id, messages, state[TODOS_KEY] as? JsonArray)
        }

        private val SAVED_AT = Regex("\"$SAVED_KEY\":(\\d+)")

        private fun savedAt(root: JsonObject): Long = (root[SAVED_KEY] as? JsonPrimitive)?.contentOrNull?.toLongOrNull() ?: 0L

        /** The time a file's first bytes name as its write time, without reading the rest. */
        fun savedAtOf(head: ByteArray): Long? = SAVED_AT.find(head.decodeToString())?.groupValues?.get(1)?.toLongOrNull()
    }
}
