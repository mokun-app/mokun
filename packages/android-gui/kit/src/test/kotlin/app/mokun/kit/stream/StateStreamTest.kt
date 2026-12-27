package app.mokun.kit.stream

import app.mokun.kit.contractJson
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class StateStreamTest {
    private val table = contractJson("state-stream").jsonObject

    private fun int(element: JsonElement?): Int? = (element as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
    private fun text(element: JsonElement?): String? = (element as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull

    private fun stamp(envelope: JsonObject) =
        StatePatchStamp(int(envelope["rev"]), int(envelope["baseRev"]), text(envelope["sessionId"]))

    @Test
    fun theConstantsAreTheTablesOnes() {
        assertEquals(table.getValue("resyncRetryInterval").jsonPrimitive.doubleOrNull, StateStreamRevision.RESYNC_RETRY_INTERVAL)
        assertEquals(table.getValue("header").jsonPrimitive.content, StateStreamRevision.HEADER)
        assertEquals(table.getValue("resyncRequest").jsonPrimitive.content, StateStreamRevision.RESYNC_REQUEST)
        assertEquals(table.getValue("replaceKeys").jsonArray.map { it.jsonPrimitive.content }, StatePatch.replaceKeys)
        assertEquals(table.getValue("replaceWhenSetKeys").jsonArray.map { it.jsonPrimitive.content }, StatePatch.replaceWhenSetKeys)
    }

    @Test
    fun everyGateCaseOfTheTable() {
        val cases = table.getValue("gate").jsonArray
        assertTrue(cases.size >= 10)
        for (case in cases) {
            val name = case.jsonObject.getValue("name").jsonPrimitive.content
            val revision = StateStreamRevision()
            case.jsonObject.getValue("steps").jsonArray.forEachIndexed { index, element ->
                val step = element.jsonObject
                val label = "$name, step ${index + 1}"
                when (val op = step.getValue("op").jsonPrimitive.content) {
                    "adopt" -> revision.adoptFull(int(step["rev"]))
                    "reset" -> revision.reset()
                    "predates" -> assertEquals(
                        step.getValue("expect").jsonPrimitive.content.toBoolean(),
                        revision.predates(int(step["fullRev"])), label,
                    )
                    "judge" -> {
                        val verdict = revision.judge(
                            stamp(step.getValue("stamp").jsonObject),
                            text(step["session"]),
                            step.getValue("at").jsonPrimitive.doubleOrNull!!,
                        )
                        val expected = when (val name = step.getValue("expect").jsonPrimitive.content) {
                            "apply" -> StateStreamRevision.Verdict.Apply
                            "drop" -> StateStreamRevision.Verdict.Drop
                            "dropAndResync" -> StateStreamRevision.Verdict.DropAndResync
                            else -> error("unknown verdict $name")
                        }
                        assertEquals(expected, verdict, label)
                        assertEquals(int(step["rev"]), revision.rev, label)
                    }
                    else -> error("unknown op $op")
                }
            }
        }
    }

    @Test
    fun everyStampCaseOfTheTable() {
        for (case in table.getValue("stamp").jsonArray) {
            val c = case.jsonObject
            val expected = c.getValue("expect").jsonObject
            assertEquals(
                StatePatchStamp(int(expected["rev"]), int(expected["baseRev"]), text(expected["sessionId"])),
                stamp(c.getValue("envelope").jsonObject),
                c.getValue("name").jsonPrimitive.content,
            )
        }
    }

    /** The value at a dotted path; a step through a list reads every element, a missing key reads null. */
    private fun project(element: JsonElement, path: List<String>): JsonElement {
        val key = path.firstOrNull() ?: return element
        return when (element) {
            is JsonObject -> project(element[key] ?: JsonNull, path.drop(1))
            is JsonArray -> JsonArray(element.map { project(it, path) })
            else -> JsonNull
        }
    }

    @Test
    fun everyMergeCaseOfTheTable() {
        val cases = table.getValue("merge").jsonArray
        assertTrue(cases.size >= 15)
        for (case in cases) {
            val c = case.jsonObject
            val name = c.getValue("name").jsonPrimitive.content
            var state = c.getValue("state").jsonObject
            val patches = c.getValue("patches").jsonArray
            val after = c.getValue("after").jsonArray
            assertEquals(patches.size, after.size, name)
            patches.forEachIndexed { index, patch ->
                state = StatePatch.apply(state, patch.jsonObject)
                for ((path, expected) in after[index].jsonObject) {
                    assertEquals(expected, project(state, path.split('.')), "$name, patch ${index + 1}, $path")
                }
            }
        }
    }

    @Test
    fun everyPresentationFieldOfALiveTurnDeltaSetsClearsAndKeeps() {
        val fields = listOf("collapsePhrases", "deliverableFiles", "bodiesDeferred")
        fun delta(turn: String, value: JsonElement?) = JsonObject(
            mapOf("liveTurnDelta" to JsonObject(mapOf("turnId" to JsonPrimitive(turn)) + fields.mapNotNull { f -> value?.let { f to it } })),
        )
        fun held(state: JsonObject, field: String) = state.getValue("liveTurnPresentation").jsonObject[field] ?: JsonNull
        var state = StatePatch.apply(JsonObject(emptyMap()), delta("t1", JsonPrimitive(true)))
        state = StatePatch.apply(state, delta("t1", null))
        for (field in fields) assertEquals(JsonPrimitive(true), held(state, field), field)
        val cleared = StatePatch.apply(state, delta("t1", JsonNull))
        for (field in fields) assertEquals(JsonNull, held(cleared, field), field)
        val next = StatePatch.apply(state, delta("t2", null))
        for (field in fields) assertEquals(JsonNull, held(next, field), field)
    }

    @Test
    fun aRailWithoutAnyStartTimeTakesTheClock() {
        val patch = JsonObject(mapOf("liveTurnDelta" to JsonObject(mapOf("turnId" to JsonPrimitive("t1")))))
        val state = StatePatch.apply(JsonObject(emptyMap()), patch) { 1234L }
        assertEquals(JsonPrimitive(1234L), state.getValue("liveTurnPresentation").jsonObject.getValue("startedAt"))
    }
}
