package app.mokun.kit.rail

import app.mokun.kit.contractJson
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RailBeatsTest {
    private val table = contractJson("rail-beats").jsonObject

    private fun JsonElement?.text(): String? = if (this == null || this is JsonNull) null else jsonPrimitive.content

    private fun strings(element: JsonElement?): List<String> = element?.jsonArray?.map { it.jsonPrimitive.content } ?: emptyList()

    private fun step(o: JsonObject): RailStep = RailStep(
        id = o.getValue("id").jsonPrimitive.content,
        kind = when (val kind = o.getValue("kind").jsonPrimitive.content) {
            "thinking" -> RailStep.Kind.THINKING
            "tool" -> RailStep.Kind.TOOL
            "answer" -> RailStep.Kind.ANSWER
            else -> error("unknown kind $kind")
        },
        phase = RailStep.Phase.valueOf(o.getValue("phase").jsonPrimitive.content.uppercase()),
        title = o["title"].text() ?: "",
        subtitle = o["subtitle"].text(),
        icon = RailStep.Icon.valueOf((o["icon"].text() ?: "tool").uppercase()),
        toolName = o["toolName"].text(),
        targetPath = o["targetPath"].text(),
        subAgentId = o["subAgentId"].text(),
    )

    private fun run(o: JsonObject) = TurnGroup.Run(
        id = o.getValue("id").jsonPrimitive.content,
        stepIds = strings(o["stepIds"]),
    )

    private fun chip(o: JsonObject) = RailChip(
        kind = RailChip.Kind.valueOf(o.getValue("kind").jsonPrimitive.content.uppercase()),
        stepIds = strings(o["stepIds"]),
        title = o["title"].text(),
        targets = strings(o["targets"]),
        moreTargets = o.getValue("moreTargets").jsonPrimitive.int,
        missingTargets = o.getValue("missingTargets").jsonPrimitive.int,
        phase = RailStep.Phase.valueOf(o.getValue("phase").jsonPrimitive.content.uppercase()),
        agentId = o["agentId"].text(),
        runId = o["runId"].text(),
        retryIds = strings(o["retryIds"]),
    )

    @Test
    fun constantsAreTheTable() {
        assertEquals(table.getValue("liveWindow").jsonPrimitive.int, RailBeats.LIVE_WINDOW)
        assertEquals(table.getValue("maxTargets").jsonPrimitive.int, RailBeats.MAX_TARGETS)
        assertEquals(
            strings(table["exploreIcons"]).map { RailStep.Icon.valueOf(it.uppercase()) }.toSet(),
            RailBeats.exploreIcons,
        )
    }

    @Test
    fun everyCaseOfTheTable() {
        val cases = table.getValue("cases").jsonArray
        assertTrue(cases.size >= 14)
        for (case in cases) {
            val c = case.jsonObject
            val name = c.getValue("name").jsonPrimitive.content
            val projection = RailBeats.project(
                steps = c.getValue("steps").jsonArray.map { step(it.jsonObject) },
                live = c.getValue("live").jsonPrimitive.boolean,
                recoveredStepIds = strings(c["recoveredStepIds"]),
                runs = c["runs"]?.jsonArray?.map { run(it.jsonObject) } ?: emptyList(),
            )
            val expectedBeats = c.getValue("beats").jsonArray.map {
                val b = it.jsonObject
                RailBeat(strings(b["thoughtIds"]), b.getValue("chips").jsonArray.map { ch -> chip(ch.jsonObject) })
            }
            assertEquals(expectedBeats, projection.beats, name)
            assertEquals(c["liveThoughtId"].text(), projection.liveThoughtId, name)
            assertEquals(c.getValue("visibleFrom").jsonPrimitive.int, projection.visibleFrom, name)
            assertEquals(c.getValue("foldedSteps").jsonPrimitive.int, projection.foldedSteps, name)
        }
    }
}
