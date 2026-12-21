package app.mokun.kit.rail

import app.mokun.kit.contractJson
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals

class RailRowFactsTest {
    private fun JsonElement?.text(): String? = if (this == null || this is JsonNull) null else jsonPrimitive.content

    @Test
    fun everyCaseOfTheTable() {
        val table = contractJson("rail-row-facts").jsonObject
        val max = table.getValue("maxPrograms").jsonPrimitive.int
        assertEquals(RailRowFacts.MAX_PROGRAMS, max)
        for (case in table.getValue("cases").jsonArray) {
            val c = case.jsonObject
            val name = c.getValue("name").jsonPrimitive.content
            val facts = RailRowFacts.resolve(
                title = c.getValue("title").jsonPrimitive.content,
                detail = c["detail"].text(),
                programs = c.getValue("programs").jsonArray.map { it.jsonPrimitive.content },
                outcome = c["outcome"].text(),
                running = c.getValue("running").jsonPrimitive.boolean,
                failed = c.getValue("failed").jsonPrimitive.boolean,
                merged = c.getValue("merged").jsonPrimitive.boolean,
                maxPrograms = max,
            )
            val e = c.getValue("expect").jsonObject
            val expected = RailRowFacts(
                detail = e["detail"].text(),
                programs = e.getValue("programs").jsonArray.map { it.jsonPrimitive.content },
                morePrograms = e.getValue("morePrograms").jsonPrimitive.int,
                outcome = e["outcome"].text(),
            )
            assertEquals(expected, facts, name)
        }
    }
}
