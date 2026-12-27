package app.mokun.kit.asks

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

class CompanionAsksTest {
    private val table = contractJson("companion-asks").jsonObject

    private fun cases(key: String): List<JsonObject> = table.getValue(key).jsonArray.map { it.jsonObject }

    private fun JsonElement?.text(): String? = if (this == null || this is JsonNull) null else jsonPrimitive.content

    private fun JsonElement?.asInt(): Int? = if (this == null || this is JsonNull) null else jsonPrimitive.int

    private fun JsonElement?.strings(): List<String>? = if (this == null || this is JsonNull) null else jsonArray.map { it.jsonPrimitive.content }

    private fun choices(element: JsonElement?): List<UserInputChoice> =
        element?.jsonArray?.map { UserInputChoice(it.jsonObject["id"].text()!!, it.jsonObject["label"].text()!!) } ?: emptyList()

    private fun submission(element: JsonElement?): UserInputSubmission? {
        if (element == null || element is JsonNull) return null
        val o = element.jsonObject
        return UserInputSubmission(o["answer"].text()!!, o["optionId"].text(), o["optionIds"].strings(), o["customText"].text())
    }

    private fun JsonObject.flag(key: String) = getValue(key).jsonPrimitive.boolean

    @Test
    fun stepPresentation() {
        for (c in cases("presentation")) {
            val name = c["name"].text()
            val p = UserInputStepPresentation.of(
                c["kind"].text(), c.flag("hasOptions"), c.flag("allowFreeform"), c.flag("multiSelect"),
                c["stepIndex"].asInt(), c["stepCount"].asInt(),
            )
            val e = c.getValue("expect").jsonObject
            assertEquals(e["kind"].text(), p.kind.wire, name)
            assertEquals(e.flag("usesNativeKindUI"), p.usesNativeKindUI, name)
            assertEquals(e.flag("showsOptions"), p.showsOptions, name)
            assertEquals(e.flag("showsFreeformField"), p.showsFreeformField, name)
            assertEquals(e.flag("isMultiSelect"), p.isMultiSelect, name)
            assertEquals(e.flag("showsAnswerRow"), p.showsAnswerRow, name)
            assertEquals(e.flag("walksSteps"), p.walksSteps, name)
            assertEquals(e.flag("isFirstStep"), p.isFirstStep, name)
            assertEquals(e.flag("isLastStep"), p.isLastStep, name)
            assertEquals(e["forwardMove"].text(), p.forwardMove.name.lowercase(), name)
            val progress = e["progress"]?.takeIf { it !is JsonNull }?.jsonObject
            assertEquals(progress?.let { UserInputProgress(it["current"].asInt()!!, it["total"].asInt()!!) }, p.progress, name)
            assertEquals(e["fallbackHint"].text(), p.fallbackHint?.wire, name)
        }
    }

    @Test
    fun answerComposition() {
        for (c in cases("single")) {
            assertEquals(submission(c["expect"]), UserInputAnswerComposer.single(choices(c["option"]?.let { kotlinx.serialization.json.JsonArray(listOf(it)) }).first()), c["name"].text())
        }
        for (c in cases("typed")) {
            assertEquals(submission(c["expect"]), UserInputAnswerComposer.typed(c["text"].text()!!), c["name"].text())
        }
        for (c in cases("multi")) {
            val got = UserInputAnswerComposer.multi(choices(c["options"]), c["selected"].strings()!!.toSet(), c["text"].text()!!)
            assertEquals(submission(c["expect"]), got, c["name"].text())
        }
        for (c in cases("stepAnswer")) {
            val got = UserInputAnswerComposer.stepAnswer(
                choices(c["options"]), c["selected"].strings()!!.toSet(), c["text"].text()!!, c.flag("multiSelect"),
            )
            assertEquals(submission(c["expect"]), got, c["name"].text())
        }
    }

    @Test
    fun toggleAndRestore() {
        for (c in cases("toggle")) {
            val next = UserInputAnswerComposer.toggled(c["selected"].strings()!!.toSet(), c["id"].text()!!)
            assertEquals(c["expect"].strings(), next.sorted(), c["name"].text())
        }
        for (c in cases("restored")) {
            val a = submission(c["answered"])!!
            val (selected, text) = UserInputAnswered(a.answer, a.optionId, a.optionIds, a.customText).restored()
            val e = c.getValue("expect").jsonObject
            assertEquals(e["selected"].strings(), selected.sorted(), c["name"].text())
            assertEquals(e["text"].text(), text, c["name"].text())
        }
    }

    @Test
    fun approvals() {
        for (c in cases("approvals")) {
            val got = ApprovalChoices.make(
                c["safetyLevel"].text(), c.flag("dryRun"), c["safetyWarning"].text(), c["alwaysOptionIds"].strings()!!,
            )
            val e = c.getValue("expect").jsonObject
            val name = c["name"].text()
            assertEquals(e["kind"].text(), got.kind.name.lowercase().replace("_run", "Run"), name)
            assertEquals(e.flag("canAllow"), got.canAllow, name)
            assertEquals(e.flag("denyIsDefault"), got.denyIsDefault, name)
            assertEquals(e["remember"].strings(), got.remember, name)
            assertEquals(e["directRemember"].text(), got.directRemember, name)
        }
    }

    @Test
    fun theRuntimesFlagsDecideTheCardAndTheRawFieldsOnlyWithoutThem() {
        val refused = ApprovalChoices.make(null, false, null, emptyList(), canAllow = false, refused = true, flagged = true)
        assertEquals(ApprovalChoices.Kind.REFUSED, refused.kind)
        assertEquals(false, refused.canAllow)
        assertEquals(true, refused.denyIsDefault)
        val allowed = ApprovalChoices.make("secret_write", false, "Writes a secret", emptyList(), canAllow = true, refused = false, flagged = false)
        assertEquals(ApprovalChoices.Kind.COMMAND, allowed.kind)
        assertEquals(true, allowed.canAllow)
        assertEquals(false, allowed.denyIsDefault)
        assertEquals(false, ApprovalChoices.make(null, false, null, emptyList(), canAllow = false, refused = false).canAllow)
        val older = ApprovalChoices.make("secret_write", false, "Writes a secret", emptyList())
        assertEquals(ApprovalChoices.Kind.REFUSED, older.kind)
        assertEquals(true, older.denyIsDefault)
    }

}
