package app.mokun.kit.rail

import app.mokun.kit.contractJson
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class RailHeaderTest {
    private val table = contractJson("rail-header").jsonObject

    private fun JsonElement?.text(): String? = if (this == null || this is JsonNull) null else jsonPrimitive.content

    private fun parts(list: JsonElement) = list.jsonArray.map {
        TurnGroup.HeaderPart(it.jsonObject.getValue("text").jsonPrimitive.content, it.jsonObject.getValue("failed").jsonPrimitive.boolean)
    }

    @Test
    fun tableKeysAreTheKitKeys() {
        assertEquals(table.getValue("timeKeys").jsonArray.map { it.jsonPrimitive.content }.toSet(), TurnGroup.TIME_KEYS)
        assertEquals(table.getValue("runningThoughtKey").jsonPrimitive.content, TurnGroup.RUNNING_THOUGHT_KEY)
    }

    @Test
    fun everyCaseOfTheTable() {
        val cases = table.getValue("cases").jsonArray
        assertTrue(cases.isNotEmpty())
        for (case in cases) {
            val c = case.jsonObject
            val name = c.getValue("name").jsonPrimitive.content
            val group = TurnGroup(
                id = "group_a",
                stepIds = listOf("a", "b"),
                collapses = true,
                headlineText = c["headlineText"].text(),
                chips = c.getValue("chips").jsonArray.map {
                    val chip = it.jsonObject
                    TurnGroup.Chip(
                        chip.getValue("key").jsonPrimitive.content,
                        chip.getValue("text").jsonPrimitive.content,
                        chip["failed"]?.jsonPrimitive?.boolean == true,
                    )
                },
            )
            val header = group.header(
                runningThoughtLabel = c["runningThoughtLabel"].text(),
                expanded = c.getValue("expanded").jsonPrimitive.boolean,
                hasFoldedRows = c.getValue("hasFoldedRows").jsonPrimitive.boolean,
            )
            assertEquals(parts(c.getValue("title")), header.title, name)
            assertEquals(c["clock"].text(), header.clock, name)
            assertEquals(c["trailing"].text(), header.trailing, name)
            assertEquals(parts(c.getValue("chipsLine")), header.chipsLine, name)
            assertEquals(c.getValue("showsDiff").jsonPrimitive.boolean, header.showsDiff, name)
        }
    }

    @Test
    fun aTimeChipAloneDoesNotNameTheWork() {
        val onlyTime = TurnGroup("g", emptyList(), true, chips = listOf(TurnGroup.Chip("collapse.worked", "t")))
        assertEquals(false, onlyTime.namesItsWork)
        val withActivity = onlyTime.copy(chips = onlyTime.chips + TurnGroup.Chip("explore.searches", "9"))
        assertEquals(true, withActivity.namesItsWork)
    }
}
