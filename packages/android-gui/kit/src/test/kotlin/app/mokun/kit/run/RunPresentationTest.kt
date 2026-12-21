package app.mokun.kit.run

import app.mokun.kit.contractJson
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class RunPresentationTest {
    private val table = contractJson("run-presentation").jsonObject

    private fun cases(key: String): List<JsonObject> = table.getValue(key).jsonArray.map { it.jsonObject }

    private fun JsonElement?.text(): String? = if (this == null || this is JsonNull) null else jsonPrimitive.content

    private fun JsonElement?.asLong(): Long? = if (this == null || this is JsonNull) null else jsonPrimitive.long

    private fun JsonElement?.asInt(): Int? = if (this == null || this is JsonNull) null else jsonPrimitive.int

    private fun JsonElement?.strings(): List<String>? = if (this == null || this is JsonNull) null else jsonArray.map { it.jsonPrimitive.content }

    private fun JsonObject.flag(key: String) = getValue(key).jsonPrimitive.boolean

    private fun JsonObject.label() = this["name"].text() ?: this["text"].text() ?: this["tokens"].text()

    @Test
    fun noticeBoundsAndParts() {
        assertEquals(table.getValue("minTitleWidth").jsonPrimitive.int, GenerationNotice.MIN_TITLE_WIDTH)
        assertEquals(table.getValue("maxTitleWidth").jsonPrimitive.int, GenerationNotice.MAX_TITLE_WIDTH)
        for (c in cases("displayWidth")) {
            assertEquals(c["width"].asInt(), GenerationNotice.displayWidth(c["text"].text()!!), c.label())
        }
        for (c in cases("splitTitle")) {
            val split = GenerationNotice.splitTitle(c["text"].text()!!)
            assertEquals(c["title"].text(), split?.first, c.label())
            assertEquals(c["detail"].text(), split?.second, c.label())
        }
    }

    @Test
    fun generationNotice() {
        for (c in cases("generationNotice")) {
            val got = GenerationNotice.of(c["phase"].text(), c["notice"].text(), c.flag("generating"))
            val want = c["expect"]?.takeIf { it !is JsonNull }?.jsonObject
            if (want == null) {
                assertNull(got, c.label())
                continue
            }
            assertNotNull(got, c.label())
            assertEquals(want["kind"].text(), got.kind.name.lowercase(), c.label())
            val stockKey = want["titleKey"].text()
            assertEquals(stockKey != null, got.usesStockTitle, c.label())
            assertEquals(want["title"].text(), got.title, c.label())
            assertEquals(want["detail"].text(), got.detail, c.label())
        }
    }

    @Test
    fun compactionDivider() {
        for (c in cases("compaction")) {
            val checkpoint = Json.decodeFromJsonElement(CompactionCheckpoint.serializer(), c.getValue("checkpoint"))
            val got = CompactionDividerDisplay.of(checkpoint)
            val e = c.getValue("expect").jsonObject
            assertEquals(e.flag("isRunning"), got.isRunning, c.label())
            assertEquals(e.flag("isFailed"), got.isFailed, c.label())
            assertEquals(e.flag("isExpandable"), got.isExpandable, c.label())
            assertEquals(e["summary"].text(), got.summary, c.label())
            val sections = e.getValue("sections").jsonArray.map {
                Json.decodeFromJsonElement(CompactionDigestSection.serializer(), it)
            }
            assertEquals(sections, got.sections, c.label())
        }
    }

    @Test
    fun todoProgress() {
        for (c in cases("todo")) {
            val got = TodoProgress.of(c["statuses"].strings()!!, c["current"]?.takeIf { it !is JsonNull }?.jsonArray?.map { it.jsonPrimitive.boolean })
            val e = c.getValue("expect").jsonObject
            assertEquals(e["statuses"].strings(), got.statuses, c.label())
            assertEquals(e["completedCount"].asInt(), got.completedCount, c.label())
            assertEquals(e["totalCount"].asInt(), got.totalCount, c.label())
            assertEquals(e["activeIndex"].asInt(), got.activeIndex, c.label())
            assertEquals(e.flag("allDone"), got.allDone, c.label())
            assertEquals(e["progressLabel"].text(), got.progressLabel, c.label())
        }
    }

    @Test
    fun contextMeter() {
        for (c in cases("contextUsage")) {
            val got = ContextUsage.of(c["used"].asLong(), c["limit"].asLong(), c["windowSource"].text(), c["usageLevel"].text())
            val want = c["expect"]?.takeIf { it !is JsonNull }?.jsonObject
            if (want == null) {
                assertNull(got, c.label())
                continue
            }
            assertNotNull(got, c.label())
            assertEquals(want["usedTokens"].asLong(), got.usedTokens, c.label())
            assertEquals(want["limitTokens"].asLong(), got.limitTokens, c.label())
            assertEquals(want.flag("windowAssumed"), got.windowAssumed, c.label())
            assertEquals(want["level"].text(), got.level.name.lowercase(), c.label())
            assertEquals(want.getValue("fraction").jsonPrimitive.double, got.fraction, 1e-9, c.label())
            assertEquals(want["percent"].asInt(), got.percent, c.label())
            assertEquals(want["compactLabel"].text(), got.compactLabel, c.label())
        }
        for (c in cases("compactTokens")) {
            assertEquals(c["label"].text(), ContextUsage.compactTokens(c["tokens"].asLong()!!), c.label())
        }
    }

    @Test
    fun thinkingLevel() {
        for (c in cases("thinkingLevel")) {
            val k = c.getValue("catalog").jsonObject
            val catalog = ThinkingLevelCatalog(k.flag("controllable"), k["levelIds"].strings()!!, k["defaultLevelId"].text()!!)
            assertEquals(c["expect"].text(), ThinkingLevelClamp.clamp(c["stored"].text()!!, catalog), c.label())
        }
    }
}
