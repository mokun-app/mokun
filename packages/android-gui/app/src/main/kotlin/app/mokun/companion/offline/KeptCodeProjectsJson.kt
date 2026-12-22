package app.mokun.companion.offline

import app.mokun.companion.chats.CodeProjectsReply
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** The kept form of a `listCodeProjects` answer: the shape the computer sends, so [CodeProjectsReply.of] reads it back. */
internal object KeptCodeProjectsJson {
    fun encode(reply: CodeProjectsReply): JsonObject = JsonObject(
        mapOf(
            "enabled" to JsonPrimitive(reply.enabled),
            "projects" to JsonArray(
                reply.projects.map {
                    JsonObject(mapOf("projectId" to JsonPrimitive(it.projectId), "name" to JsonPrimitive(it.name), "live" to JsonPrimitive(it.live)))
                },
            ),
        ),
    )
}
