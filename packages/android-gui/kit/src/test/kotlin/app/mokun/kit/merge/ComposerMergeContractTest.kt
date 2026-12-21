package app.mokun.kit.merge

import app.mokun.kit.contractJson
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

class ComposerMergeContractTest {
    private val contract = contractJson("composer-merge").jsonObject

    private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.contentOrNull
    private fun JsonObject.strings(key: String): List<String> = getValue(key).jsonArray.map { it.jsonPrimitive.content }
    private fun JsonObject.bool(key: String): Boolean = getValue(key).jsonPrimitive.booleanOrNull!!
    private fun JsonElement.items(): List<JsonObject> = jsonArray.map { it.jsonObject }
    private fun section(name: String): List<JsonObject> = contract.getValue(name).items().also { assertTrue(it.isNotEmpty(), name) }

    @Test
    fun restoredAndEdit() {
        for (case in section("restored")) {
            assertEquals(case.str("expected"), ComposerTextMerge.restored(case.str("rejected")!!, case.str("current")!!), case.str("name"))
        }
        for (case in section("editReplacesDraft")) {
            assertEquals(case.bool("expected"), ComposerTextMerge.editReplacesDraft(case.str("text")!!, case.bool("editing")), case.str("name"))
        }
    }

    @Test
    fun dictation() {
        for (script in section("dictation")) {
            val merge = DictationMerge(script.str("base")!!)
            for ((index, step) in script.getValue("steps").items().withIndex()) {
                assertEquals(
                    step.str("expected"),
                    merge.apply(step.str("transcript")!!, step.str("current")!!),
                    "${script.str("name")}, step ${index + 1}",
                )
            }
        }
    }

    @Test
    fun recognizerLocale() {
        for (case in section("recognizerLocale")) {
            assertEquals(case.str("expected"), RecognizerLocale.pick(case.strings("preferred"), case.strings("supported")), case.str("name"))
        }
    }

    @Test
    fun recipients() {
        for (case in section("recipients")) {
            assertEquals(case.strings("expected"), EmailDraftFields.recipients(case.str("text")!!), case.str("name"))
        }
        for (case in section("recipientText")) {
            assertEquals(case.str("expected"), EmailDraftFields.recipientText(case.strings("addresses")), case.str("name"))
        }
    }

    private fun presentation(o: JsonObject) = EmailDraftPresentation(
        o.strings("to"), o.strings("cc"), o.strings("bcc"), o.str("subject")!!, o.str("body")!!, o.str("mailtoUrl")!!,
    )

    private fun fields(o: JsonObject) = EmailDraftFields(o.strings("to"), o.strings("cc"), o.strings("bcc"), o.str("subject")!!, o.str("body")!!)

    @Test
    fun draftScripts() {
        val draft = contract.getValue("emailDraft").jsonObject
        for (script in draft.getValue("cases").items()) {
            val saved = ArrayList<EmailDraftFields>()
            val model = EmailDraftModel(presentation(script.getValue("seed").jsonObject))
            for ((index, step) in script.getValue("steps").items().withIndex()) {
                val label = "${script.str("name")}, step ${index + 1}"
                when (step.str("op")) {
                    "edit" -> {
                        step.str("toText")?.let { model.toText = it }
                        step.str("ccText")?.let { model.ccText = it }
                        step.str("bccText")?.let { model.bccText = it }
                        step.str("subject")?.let { model.subject = it }
                        step.str("body")?.let { model.body = it }
                    }
                    "adopt" -> model.adopt(presentation(step.getValue("incoming").jsonObject))
                    "flush" -> {
                        val succeeds = step.bool("succeeds")
                        val flushed = model.flush { f ->
                            saved.add(f)
                            if (succeeds) EmailDraftSaveResult(true, mailtoUrl = step.str("mailtoUrl")) else EmailDraftSaveResult(false, step.str("reason"))
                        }
                        assertEquals(step.bool("flushed"), flushed, label)
                    }
                    else -> error("unknown op in $label")
                }
                val expect = step["expect"] as? JsonObject ?: continue
                expect.str("subject")?.let { assertEquals(it, model.subject, label) }
                expect.str("body")?.let { assertEquals(it, model.body, label) }
                expect.str("toText")?.let { assertEquals(it, model.toText, label) }
                expect.str("ccText")?.let { assertEquals(it, model.ccText, label) }
                expect.str("bccText")?.let { assertEquals(it, model.bccText, label) }
                expect.str("mailtoUrl")?.let { assertEquals(it, model.mailtoUrl, label) }
                if ("hasUnsavedEdits" in expect) assertEquals(expect.bool("hasUnsavedEdits"), model.hasUnsavedEdits, label)
                if ("failure" in expect) {
                    val want = expect.str("failure")
                    if (want == null) assertNull(model.failure, label) else assertEquals(want, model.failure, label)
                }
                (expect["saved"] as? JsonArray)?.let { list -> assertEquals(list.map { fields(it.jsonObject) }, saved.toList(), label) }
            }
        }
    }
}
