package app.mokun.kit.markdown

import app.mokun.kit.contractJson
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.longOrNull
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class MarkdownContractTest {
    private val table = contractJson("markdown-blocks").jsonObject

    private fun JsonObject.str(key: String): String = getValue(key).jsonPrimitive.content
    private fun JsonElement.strings(): List<String> = jsonArray.map { it.jsonPrimitive.content }

    private fun block(json: JsonObject): MarkdownBlock = when (val type = json.str("type")) {
        "heading" -> MarkdownBlock.Heading(json.getValue("level").jsonPrimitive.int, json.str("text"))
        "prose" -> MarkdownBlock.Prose(json.str("text"))
        "list" -> MarkdownBlock.ListBlock(
            json.getValue("items").jsonArray.map {
                val item = it.jsonObject
                MarkdownListItem(
                    item.getValue("depth").jsonPrimitive.int,
                    item.getValue("number").jsonPrimitive.longOrNull,
                    item.str("text"),
                )
            },
        )
        "code" -> MarkdownBlock.Code(json.str("lang"), json.str("code"))
        "mermaid" -> MarkdownBlock.Mermaid(json.str("code"))
        "math" -> MarkdownBlock.Math(json.str("code"))
        "blockquote" -> MarkdownBlock.Blockquote(json.str("text"))
        "rule" -> MarkdownBlock.Rule
        "table" -> MarkdownBlock.Table(json.getValue("headers").strings(), json.getValue("rows").jsonArray.map { it.strings() })
        "image" -> MarkdownBlock.Image(json.str("alt"), json.str("url"))
        else -> error("unknown block type $type")
    }

    @Test
    fun everyParseCaseOfTheTable() {
        val cases = table.getValue("parse").jsonArray
        assertTrue(cases.size >= 70)
        for (case in cases) {
            val c = case.jsonObject
            val name = c.str("name")
            val parsed = MarkdownParser.parseLines(MarkdownParser.normalize(c.str("input")).split("\n"))
            assertEquals(c.getValue("blocks").jsonArray.map { block(it.jsonObject) }, parsed.blocks, name)
            assertEquals(c.getValue("startLines").jsonArray.map { it.jsonPrimitive.int }, parsed.startLines, name)
            assertEquals(parsed.blocks, MarkdownParser.parse(c.str("input")), name)
        }
    }

    @Test
    fun everyFenceCaseOfTheTable() {
        val cases = table.getValue("fences").jsonArray
        assertTrue(cases.size >= 10)
        for (case in cases) {
            val c = case.jsonObject
            val code = MarkdownParser.parse(c.str("input")).filterIsInstance<MarkdownBlock.Code>()
                .map { it.lang to it.code }
            val expected = c.getValue("blocks").jsonArray.map {
                it.jsonObject.str("lang") to it.jsonObject.str("code")
            }
            assertEquals(expected, code, c.str("name"))
        }
    }

    @Test
    fun theMemoMatchesAFullParseAtEveryPrefixAndReparsesOnlyTheTail() {
        val stream = table.getValue("stream").jsonObject
        for (item in stream.getValue("texts").jsonArray) {
            val name = item.jsonObject.str("name")
            val text = item.jsonObject.str("text")
            val memo = MarkdownParseMemo()
            for (end in 1..text.length) {
                val prefix = text.substring(0, end)
                assertEquals(MarkdownParser.parse(prefix), memo.blocks(prefix), "$name: prefix of $end characters")
            }
            assertEquals(stream.getValue("fullParsesAfterAllPrefixes").jsonPrimitive.int, memo.fullParses, name)
            memo.blocks(text)
            memo.blocks(text)
            assertEquals(stream.getValue("fullParsesAfterSameText").jsonPrimitive.int, memo.fullParses, name)
            memo.blocks(stream.str("otherText"))
            assertEquals(stream.getValue("fullParsesAfterOtherText").jsonPrimitive.int, memo.fullParses, name)
        }
    }

    @Test
    fun everyMediaCaseOfTheTable() {
        for (case in table.getValue("media").jsonArray) {
            val c = case.jsonObject
            val expected = c.getValue("segments").jsonArray.map {
                val s = it.jsonObject
                if (s.str("type") == "image") MarkdownProseMedia.Segment.Image(s.str("alt"), s.str("url"))
                else MarkdownProseMedia.Segment.Text(s.str("text"))
            }
            assertEquals(expected, MarkdownProseMedia.split(c.str("text")), c.str("name"))
        }
    }

    @Test
    fun everyCitationCaseOfTheTable() {
        val citations = table.getValue("citations").jsonObject
        assertEquals(citations.str("pattern"), CitationMarkers.PATTERN)
        for (case in citations.getValue("cases").jsonArray) {
            val c = case.jsonObject
            val urls = c.getValue("urls").jsonArray.map { it.jsonPrimitive.contentOrNull }
            assertEquals(c.str("expected"), CitationMarkers.linked(c.str("text"), urls), c.str("name"))
        }
    }

    private fun bounds(name: String): TableColumnBounds {
        val b = table.getValue("tableBounds").jsonObject.getValue(name).jsonObject
        fun range(key: String) = b.getValue(key).jsonArray.map { it.jsonPrimitive.double }.let { it[0]..it[1] }
        return TableColumnBounds(range("prose"), range("path"), b.getValue("cellPadding").jsonPrimitive.double)
    }

    private fun assertWidths(expected: JsonElement, actual: List<Double>, message: String) {
        val want = expected.jsonArray.map { it.jsonPrimitive.double }
        assertEquals(want.size, actual.size, message)
        want.zip(actual).forEach { (w, a) -> assertEquals(w, a, 0.001, message) }
    }

    @Test
    fun theBoundsAreTheTablesOnes() {
        assertEquals(bounds("wide"), TableColumnBounds.Wide)
        assertEquals(bounds("narrow"), TableColumnBounds.Narrow)
    }

    @Test
    fun everyLayoutCaseOfTheTable() {
        val layouts = table.getValue("tableLayouts").jsonArray
        assertTrue(layouts.size >= 15)
        for (item in layouts) {
            val c = item.jsonObject
            val name = c.str("name")
            val perChar = c.getValue("measurePerChar").jsonPrimitive.doubleOrNull
            val layout = MarkdownTableLayout(
                c.getValue("headers").strings(),
                c.getValue("rows").jsonArray.map { it.strings() },
                c.getValue("fontSize").jsonPrimitive.double,
                bounds(c.str("bounds")),
                perChar?.let { per -> { text: String -> text.length * per } },
            )
            assertEquals(c.getValue("colCount").jsonPrimitive.int, layout.colCount, name)
            assertEquals(c.getValue("pathColumns").jsonArray.map { it.jsonPrimitive.boolean }, layout.pathColumns, name)
            assertWidths(c.getValue("naturalWidths"), layout.naturalWidths, name)
            assertEquals(c.getValue("naturalTotal").jsonPrimitive.double, layout.naturalTotal, 0.001, name)
            assertWidths(c.getValue("minimumWidths"), layout.minimumWidths, name)
            for (container in c.getValue("containers").jsonArray) {
                val k = container.jsonObject
                val width = k.getValue("width").jsonPrimitive.double
                val label = "$name at $width"
                assertEquals(k.getValue("needsScroll").jsonPrimitive.boolean, layout.needsHorizontalScroll(width), label)
                assertWidths(k.getValue("resolved"), layout.resolvedWidths(width), label)
                val fitted = k.getValue("fitted")
                if (fitted is JsonNull) assertNull(layout.fittedWidths(width), label)
                else assertWidths(fitted, assertNotNull(layout.fittedWidths(width), label), label)
            }
        }
    }

    @Test
    fun everyCellTextCaseOfTheTable() {
        for (item in table.getValue("tableText").jsonArray) {
            val c = item.jsonObject
            val text = c.str("text")
            assertEquals(c.str("stripped"), MarkdownTableText.stripInlineMarkdown(text), text)
            assertEquals(c.getValue("pathLike").jsonPrimitive.boolean, MarkdownTableText.isPathLike(text), text)
            assertEquals(c.getValue("containsLink").jsonPrimitive.boolean, MarkdownTableText.containsLink(text), text)
        }
    }
}
