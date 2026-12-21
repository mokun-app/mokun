package app.mokun.kit.rail

import app.mokun.kit.contractJson
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class TextMorphSplitTest {
    @Test
    fun everyCaseOfTheTable() {
        val cases = contractJson("text-morph").jsonObject.getValue("cases").jsonArray
        assertTrue(cases.size >= 10)
        for (case in cases) {
            val c = case.jsonObject
            val name = c.getValue("name").jsonPrimitive.content
            val split = TextMorphSplit.split(
                c.getValue("old").jsonPrimitive.content,
                c.getValue("new").jsonPrimitive.content,
                c.getValue("keep").jsonPrimitive.boolean,
            )
            val expected = TextMorphSplit(
                c.getValue("prefix").jsonPrimitive.content,
                c.getValue("leaving").jsonPrimitive.content,
                c.getValue("entering").jsonPrimitive.content,
                c.getValue("suffix").jsonPrimitive.content,
            )
            assertEquals(expected, split, name)
        }
    }

    @Test
    fun partsRebuildBothTexts() {
        val split = TextMorphSplit.split("Liest  a.ts z", "Liest  b.ts z")
        assertEquals("Liest  a.ts z", split.prefix + split.leaving + split.suffix)
        assertEquals("Liest  b.ts z", split.prefix + split.entering + split.suffix)
        assertTrue(!split.isUnchanged)
        assertTrue(TextMorphSplit.split("x", "x").isUnchanged)
    }
}
