package app.mokun.kit.rail

import app.mokun.kit.contractJson
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long

/** Reads `contracts/rail-steps.json`. */
internal object RailStepsContract {
    val table: JsonObject = contractJson("rail-steps").jsonObject

    fun cases(key: String): List<JsonObject> = table.getValue(key).jsonArray.map { it.jsonObject }

    fun JsonElement?.text(): String? = if (this == null || this is JsonNull) null else jsonPrimitive.content

    fun JsonElement?.asLong(): Long? = if (this == null || this is JsonNull) null else jsonPrimitive.long

    fun JsonElement?.asDouble(): Double? = if (this == null || this is JsonNull) null else jsonPrimitive.double

    fun JsonElement?.asInt(): Int? = if (this == null || this is JsonNull) null else jsonPrimitive.int

    fun JsonElement?.strings(): List<String> = (this as? JsonArray)?.map { it.jsonPrimitive.content } ?: emptyList()

    fun steps(element: JsonElement?): List<RailStep> = (element as? JsonArray)?.map { step(it.jsonObject) } ?: emptyList()

    fun step(o: JsonObject): RailStep = RailStep(
        id = o["id"].text() ?: "",
        kind = RailStep.Kind.valueOf((o["kind"].text() ?: "tool").uppercase()),
        phase = RailStep.Phase.valueOf((o["phase"].text() ?: "completed").uppercase()),
        title = o["title"].text() ?: "",
        summary = o["summary"].text() ?: "",
        subtitle = o["subtitle"].text(),
        icon = RailStep.Icon.valueOf((o["icon"].text() ?: "tool").uppercase()),
        reasoning = o["reasoning"].text(),
        toolName = o["toolName"].text(),
        targetPath = o["targetPath"].text(),
        startedAt = o["startedAt"].asDouble(),
        completedAt = o["completedAt"].asDouble(),
        thinkingDurationMs = o["thinkingDurationMs"].asLong(),
        additions = o["additions"].asInt(),
        deletions = o["deletions"].asInt(),
        countsInDiff = (o["countsInDiff"] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.boolean,
        messageId = o["messageId"].text(),
    )

    /** The value of one field of a step, in the table's own spelling. */
    fun field(step: RailStep, key: String): Any? = when (key) {
        "id" -> step.id
        "phase" -> step.phase.name.lowercase()
        "title" -> step.title
        "summary" -> step.summary
        "subtitle" -> step.subtitle
        "icon" -> step.icon.name.lowercase()
        "reasoning" -> step.reasoning
        "thinkingDurationMs" -> step.thinkingDurationMs
        "startedAt" -> step.startedAt?.toLong()
        "completedAt" -> step.completedAt?.toLong()
        else -> error("unknown step field $key")
    }
}
