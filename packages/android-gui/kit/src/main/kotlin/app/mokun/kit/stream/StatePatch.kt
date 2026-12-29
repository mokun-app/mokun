package app.mokun.kit.stream

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull

/**
 * How a `statePatch` frame's keys combine into the held state, a JSON object of wire keys.
 * A key the patch does not name is never touched.
 */
public object StatePatch {
    /** Keys that follow the patch by presence: a value replaces, an explicit `null` clears. */
    public val replaceKeys: List<String> = listOf(
        "generating", "generationPhase", "generationNotice", "canResumeGeneration", "contextTokens",
        "contextUsageLevel", "maxContextTokens", "contextWindowSource", "attachments", "toolDiagnostics",
        "folderIndexProgress", "sessionActivity", "agentsStatus", "todos", "talk", "pendingPermission",
        "approvalMode", "streamingText", "streamingReasoning", "completionTokens", "isLoading", "activeTool",
        "activeToolCallId", "liveTurnPresentation",
    )

    /** Keys that replace only with a non-null value. */
    public val replaceWhenSetKeys: List<String> =
        listOf("messages", "sessionId", "activeModel", "activeProvider", "chatThinkingEffective")

    /** Presentation fields a live-turn delta carries when they change (runtime `ipc/live-turn-delta.ts`). */
    private val railFields =
        listOf(
            "collapseSummary",
            "collapsePhrases",
            "groups",
            "filesChanged",
            "deliverableFiles",
            "bodiesDeferred",
            "designStage",
        )

    private val appendKeys = listOf("streamingTextAppend" to "streamingText", "streamingReasoningAppend" to "streamingReasoning")

    /** [nowMillis] stands in for a rail's start when neither the delta nor the held rail has one. */
    public fun apply(state: JsonObject, patch: JsonObject, nowMillis: () -> Long = System::currentTimeMillis): JsonObject {
        val next = state.toMutableMap()
        for (key in replaceWhenSetKeys) patch[key]?.takeIf { it !is JsonNull }?.let { next[key] = it }
        for (key in replaceKeys) patch[key]?.let { next[key] = it }
        patch["composerQueue"]?.let { next["composerQueue"] = queue(it) }
        for ((appendKey, target) in appendKeys) {
            val delta = (patch[appendKey] as? JsonPrimitive)?.takeIf { it.isString }?.content
            if (!delta.isNullOrEmpty()) {
                next[target] = JsonPrimitive(((next[target] as? JsonPrimitive)?.contentOrNull ?: "") + delta)
            }
        }
        (patch["liveTurnDelta"] as? JsonObject)?.let { delta ->
            applyRailDelta(next["liveTurnPresentation"] as? JsonObject, delta, nowMillis)?.let { next["liveTurnPresentation"] = it }
        }
        (patch["messagesDelta"] as? JsonObject)?.let { next["messages"] = applyMessagesDelta(next["messages"], it) }
        return JsonObject(next)
    }

    /** An array (current), a single legacy object (one item), anything else (none). */
    private fun queue(value: JsonElement): JsonArray = when (value) {
        is JsonArray -> JsonArray(value.filterIsInstance<JsonObject>())
        is JsonObject -> JsonArray(listOf(value))
        else -> JsonArray(emptyList())
    }

    private fun applyRailDelta(held: JsonObject?, delta: JsonObject, nowMillis: () -> Long): JsonObject? {
        val turnId = (delta["turnId"] as? JsonPrimitive)?.contentOrNull ?: return null
        val base = held?.takeIf { (it["turnId"] as? JsonPrimitive)?.contentOrNull == turnId }
        val steps = ((base?.get("steps") as? JsonArray) ?: JsonArray(emptyList())).toMutableList()
        val remove = (delta["removeStepIds"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }?.toSet().orEmpty()
        steps.removeAll { id(it) in remove }
        for (step in (delta["upsertSteps"] as? JsonArray).orEmpty()) {
            val index = steps.indexOfFirst { id(it) == id(step) }
            if (index >= 0) steps[index] = step else steps.add(step)
        }
        val rail = (base ?: JsonObject(emptyMap())).toMutableMap()
        rail["turnId"] = JsonPrimitive(turnId)
        rail["steps"] = JsonArray(steps)
        rail["startedAt"] = delta["startedAt"]?.takeIf { it !is JsonNull } ?: base?.get("startedAt") ?: JsonPrimitive(nowMillis())
        for (key in railFields) delta[key]?.let { rail[key] = it }
        return JsonObject(rail)
    }

    private fun applyMessagesDelta(held: JsonElement?, delta: JsonObject): JsonArray {
        val messages = ((held as? JsonArray) ?: JsonArray(emptyList())).toMutableList()
        val remove = (delta["removeIds"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }?.toSet().orEmpty()
        messages.removeAll { id(it) in remove }
        for (message in (delta["upsert"] as? JsonArray).orEmpty()) {
            val index = messages.indexOfFirst { id(it) == id(message) }
            if (index >= 0) {
                messages[index] = message
                continue
            }
            val order = order(message)
            val insertAt = messages.indexOfFirst { order(it) > order }
            if (insertAt >= 0) messages.add(insertAt, message) else messages.add(message)
        }
        return JsonArray(messages)
    }

    private fun id(element: JsonElement): String? = ((element as? JsonObject)?.get("id") as? JsonPrimitive)?.contentOrNull

    /** A message without an order counts as the last. */
    private fun order(element: JsonElement): Long =
        ((element as? JsonObject)?.get("order") as? JsonPrimitive)?.longOrNull ?: Long.MAX_VALUE
}
