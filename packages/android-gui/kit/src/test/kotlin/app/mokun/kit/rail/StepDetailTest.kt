package app.mokun.kit.rail

import app.mokun.kit.contractJson
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class StepDetailTest {
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun everyCaseOfTheTable() {
        val cases = contractJson("step-detail").jsonObject.getValue("cases").jsonArray
        assertTrue(cases.isNotEmpty())
        for (case in cases) {
            val c = case.jsonObject
            val name = c.getValue("name").jsonPrimitive.content
            val detail = json.decodeFromJsonElement<StepDetail>(c.getValue("detail"))
            val expected = c.getValue("expected").jsonObject
            val label = expected.getValue("rawControlLabel").let { if (it is JsonNull) null else it.jsonPrimitive.content }
            assertEquals(label, detail.rawControlLabel, name)
            assertEquals(expected.getValue("showsOutputDirectly").jsonPrimitive.boolean, detail.showsOutputDirectly, name)
            val blocks = expected.getValue("blocks").jsonArray.map { it.jsonPrimitive.content.uppercase() }
            assertEquals(blocks, detail.blocks.map { it.name }, name)
        }
    }

    @Test
    fun failureHeadlineIsTheFirstLineOrTheFailedCheckReason() {
        assertEquals("Code: E_SAMPLE", StepDetail(failure = "Code: E_SAMPLE\nAnchor: render(").failureHeadline)
        val checks = listOf(
            StepDetailCheck("title", true),
            StepDetailCheck("#grid", false, code = true, note = "not found"),
        )
        assertEquals("not found", StepDetail(checks = checks).failureHeadline)
        assertEquals("size: too big", StepDetail(checks = listOf(StepDetailCheck("size", false, note = "too big"))).failureHeadline)
        assertNull(StepDetail().failureHeadline)
    }
}
