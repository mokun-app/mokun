package app.mokun.kit.rail

import app.mokun.kit.rail.RailStepsContract.cases
import app.mokun.kit.rail.RailStepsContract.asDouble
import app.mokun.kit.rail.RailStepsContract.field
import app.mokun.kit.rail.RailStepsContract.asInt
import app.mokun.kit.rail.RailStepsContract.asLong
import app.mokun.kit.rail.RailStepsContract.step
import app.mokun.kit.rail.RailStepsContract.steps
import app.mokun.kit.rail.RailStepsContract.strings
import app.mokun.kit.rail.RailStepsContract.table
import app.mokun.kit.rail.RailStepsContract.text
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.long
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RailStepsTest {
    private fun JsonObject.name() = this["name"].text() ?: ""

    private val englishTemplate = { title: String, count: Int -> "$title, $count times" }

    @Test
    fun constantsAreTheTable() {
        assertEquals(table.getValue("minDisplayedMs").jsonPrimitive.long, ThinkingDuration.MIN_DISPLAYED_MS)
        assertEquals(table.getValue("minRunningSeconds").jsonPrimitive.int, ThinkingDuration.MIN_RUNNING_SECONDS)
        assertEquals("{title}, {count} times", table.getValue("repeatedTitleTemplate").jsonPrimitive.content)
    }

    @Test
    fun coalesceThinking() {
        for (c in cases("coalesceThinking")) {
            val merged = TurnStepCoalesce.coalesceThinking(steps(c["steps"]))
            val expected = c.getValue("expect").jsonArray.map { it.jsonObject }
            assertEquals(expected.size, merged.size, c.name())
            for ((got, want) in merged.zip(expected)) {
                for ((key, value) in want) {
                    val expectedValue: Any? = when {
                        value is JsonNull -> null
                        key == "thinkingDurationMs" || key == "startedAt" || key == "completedAt" -> value.jsonPrimitive.long
                        else -> value.jsonPrimitive.content
                    }
                    assertEquals(expectedValue, field(got, key), "${c.name()}: $key")
                }
            }
        }
    }

    @Test
    fun toolTitleBase() {
        for (c in cases("toolTitleBase")) {
            assertEquals(c["base"].text(), TurnStepCoalesce.toolTitleBase(c["title"].text()!!, englishTemplate), c.name())
        }
    }

    @Test
    fun withoutATemplateOnlyTheParenthesisFormStrips() {
        assertEquals("Searched web, 3 times", TurnStepCoalesce.toolTitleBase("Searched web, 3 times"))
        assertEquals("Searched web", TurnStepCoalesce.toolTitleBase("Searched web (3)"))
    }

    @Test
    fun thoughtDuration() {
        for (c in cases("thoughtDuration")) {
            val got = ThinkingDuration.thought(c["ms"].asLong()!!)
            assertEquals(c["minutes"].asInt(), got.minutes, "${c["ms"]}")
            assertEquals(c["seconds"].asInt(), got.seconds, "${c["ms"]}")
        }
    }

    @Test
    fun thinkingStepMilliseconds() {
        for (c in cases("thinkingStepMs")) {
            val got = ThinkingDuration.stepMs(step(c.getValue("step").jsonObject), c["nowMs"].asLong()!!)
            assertEquals(c["ms"].asLong(), got, c.name())
        }
    }

    @Test
    fun settledSecondsAndRunningSince() {
        for (c in cases("settledSeconds")) {
            assertEquals(c["seconds"].asInt(), ThinkingDuration.settledSeconds(steps(c["steps"])), c.name())
        }
        for (c in cases("runningSince")) {
            assertEquals(c["startedAt"].asDouble(), ThinkingDuration.runningSince(steps(c["steps"])), c.name())
        }
    }

    @Test
    fun runLabels() {
        for (c in cases("roundSummary")) {
            val facts = RailRunLabels.roundFacts(c["edits"].asInt()!!, c["lookups"].asInt()!!)
            val want = c.getValue("parts").jsonArray.map { it.jsonObject }
                .map { RoundFact(it["key"].text()!!, it["count"].asInt()!!) }
            assertEquals(want, facts, c.name())
        }
        for (c in cases("checkLabel")) {
            val icons = c["icons"].strings().map { RailStep.Icon.valueOf(it.uppercase()) }
            val key = RailRunLabels.checkKey(icons.map { RailStep("s", RailStep.Kind.TOOL, RailStep.Phase.COMPLETED, icon = it) })
            assertEquals(c["key"].text(), key, c.name())
        }
    }

    @Test
    fun technicalText() {
        for (c in cases("technicalDump")) {
            assertEquals(
                c.getValue("technical").jsonPrimitive.boolean, TechnicalDump.looksLikeTechnicalDump(c["text"].text()!!), c.name(),
            )
        }
        for (c in cases("failureFallback")) {
            assertEquals(c["line"].text(), TechnicalDump.failureLine(c["raw"].text(), c["summary"].text(), c["subtitle"].text()), c.name())
        }
        for (c in cases("urlOrHost")) {
            assertEquals(c.getValue("matches").jsonPrimitive.boolean, TechnicalDump.looksLikeUrlOrHost(c["text"].text()!!), c.name())
        }
    }

    @Test
    fun toolIconsAndLiveSteps() {
        for (c in cases("toolIcon")) {
            assertEquals(c["icon"].text(), TurnStepLogic.iconForToolName(c["toolName"].text()).name.lowercase(), "${c["toolName"]}")
        }
        for (c in cases("liveSteps")) {
            val all = steps(c["steps"])
            assertEquals(c["live"].strings(), TurnStepLogic.liveRunning(all).map { it.id }, c.name())
            assertEquals(c["history"].strings(), TurnStepLogic.collapsedHistory(all).map { it.id }, c.name())
        }
    }

    @Test
    fun elapsedTime() {
        for (c in cases("turnElapsed")) {
            assertEquals(c["ms"].asLong(), ThinkingDuration.turnElapsedMs(steps(c["steps"]), c["nowMs"].asLong()!!), c.name())
        }
        for (c in cases("elapsedLabel")) {
            val parts = ThinkingDuration.elapsed(c["ms"].asLong()!!)
            assertEquals(
                listOf(c["hours"].asInt(), c["minutes"].asInt(), c["seconds"].asInt(), c["totalSeconds"].asInt()),
                listOf(parts.hours, parts.minutes, parts.seconds, parts.totalSeconds), "${c["ms"]}",
            )
        }
        for (c in cases("summaryCarriesDuration")) {
            assertEquals(
                c.getValue("carries").jsonPrimitive.boolean, ThinkingDuration.summaryCarriesDuration(steps(c["steps"]), 0), c.name(),
            )
        }
    }

    @Test
    fun narration() {
        for (c in cases("narrationCovered")) {
            val rows = c.getValue("messages").jsonArray.map {
                val o = it.jsonObject
                RailNarration.Row(o["id"].text()!!, o["rail"]?.let { rail -> steps(rail) })
            }
            assertEquals(c["covered"].strings().toSet(), RailNarration.coveredIds(rows, steps(c["liveSteps"])), c.name())
        }
        for (c in cases("narrationOwnSteps")) {
            val ids = RailNarration.railSteps(steps(c["steps"]), c["ownId"].text()!!).map { it.id }
            assertEquals(c["ids"].strings(), ids, c.name())
        }
    }

    @Test
    fun liveReasoningOverlay() {
        for (c in cases("liveReasoningOverlay")) {
            val got = TurnStepLogic.overlayLiveReasoning(steps(c["steps"]), c["streaming"].text())
            val want = c.getValue("reasoning").jsonArray.map { it.jsonObject }.map { it["id"].text() to it["reasoning"].text() }
            assertEquals(want, got.map { it.id to it.reasoning }, c.name())
        }
    }

    @Test
    fun diffsAndFinishedDetail() {
        for (c in cases("filesChanged")) {
            val all = steps(c["steps"])
            val total = c.getValue("total").jsonObject
            assertEquals(DiffTotal(total["additions"].asInt()!!, total["deletions"].asInt()!!), TurnStepLogic.diffTotal(all), c.name())
            val files = (c["files"] as? kotlinx.serialization.json.JsonArray)?.map {
                val o = it.jsonObject
                FileChange(o["path"].text()!!, o["displayName"].text()!!, o["additions"].asInt()!!, o["deletions"].asInt()!!)
            }
            assertEquals(files, TurnStepLogic.filesChanged(all), c.name())
        }
        for (c in cases("finishedDetail")) {
            val s = c.getValue("step").jsonObject
            assertEquals(c["detail"].text(), TurnStepLogic.finishedDetail(s["title"].text()!!, s["subtitle"].text(), s["summary"].text()), c.name())
        }
    }

    @Test
    fun aTestCanFail() {
        assertTrue(JsonPrimitive("x").content == "x")
        assertNull(TurnStepLogic.filesChanged(emptyList()))
    }
}
