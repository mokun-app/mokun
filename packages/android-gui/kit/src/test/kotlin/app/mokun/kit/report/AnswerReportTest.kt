package app.mokun.kit.report

import app.mokun.kit.contractJson
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

class AnswerReportTest {
    private val contract = contractJson("answer-report").jsonObject
    private val required = contract.getValue("required").jsonObject
    private val optional = contract.getValue("optional").jsonObject

    private fun sent(note: String = "", answer: String? = null, model: String? = "example-model") =
        Json.parseToJsonElement(AnswerReport.of(ReportReason.Other, model, "Android 1.0.0", "de", note, answer).toJson()).jsonObject

    @Test
    fun `address, reasons and lengths are the contract's`() {
        assertEquals(contract.getValue("endpoint").jsonPrimitive.content, AnswerReport.ENDPOINT)
        assertEquals(contract.getValue("reasons").jsonArray.map { it.jsonPrimitive.content }, ReportReason.entries.map { it.wire })
        assertEquals(required.getValue("model").jsonPrimitive.int, AnswerReport.MAX_MODEL)
        assertEquals(optional.getValue("note").jsonPrimitive.int, AnswerReport.MAX_NOTE)
        assertEquals(optional.getValue("answer").jsonPrimitive.int, AnswerReport.MAX_ANSWER)
    }

    @Test
    fun `only the required facts leave the phone unless the person adds more`() {
        assertEquals(required.keys, sent().keys)
        assertEquals(required.keys, sent(note = "  \n", answer = " ").keys)
        assertEquals(required.keys + optional.keys, sent(note = "Example", answer = "Example answer").keys)
    }

    @Test
    fun `a long text is cut without splitting a character`() {
        val text = "a".repeat(AnswerReport.MAX_NOTE - 1) + "😀"
        val note = sent(note = text).getValue("note").jsonPrimitive.content
        assertEquals("a".repeat(AnswerReport.MAX_NOTE - 1), note)
        assertTrue(sent(answer = "b".repeat(9000)).getValue("answer").jsonPrimitive.content.length == AnswerReport.MAX_ANSWER)
    }

    @Test
    fun `a model that is a file is named without its folders`() {
        assertEquals("example.gguf", AnswerReport.modelName("/Users/example/models/example.gguf"))
        assertEquals("example.gguf", AnswerReport.modelName("C:\\Users\\example\\example.gguf"))
        assertEquals("example.gguf", AnswerReport.modelName("C:/Users/example/example.gguf"))
        assertEquals("example", AnswerReport.modelName("~/models/example/"))
        assertEquals("vendor/example-model", AnswerReport.modelName("vendor/example-model"))
        assertEquals("unknown", AnswerReport.modelName(null))
        assertEquals("unknown", AnswerReport.modelName(" "))
    }
}
