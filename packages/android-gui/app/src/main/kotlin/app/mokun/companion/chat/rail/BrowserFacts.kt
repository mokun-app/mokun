package app.mokun.companion.chat.rail

import app.mokun.client.wire.PresentationPhase
import app.mokun.client.wire.TurnStepSnapshot
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

/** One line of a browser step card: what the call did and how it ended. */
internal data class BrowserCardStep(val label: String, val phase: PresentationPhase)

/** The card of one stretch of browser calls; the first step of the stretch carries it. */
internal data class BrowserCard(
    val phase: PresentationPhase,
    val title: String,
    val steps: List<BrowserCardStep>,
    val showUrl: String?,
    val showTabId: String?,
    val count: Int,
)

/** What `step.browser` says (runtime `BrowserStepFacts`): a reshaped part reads as absent, never as a lost step. */
internal object BrowserFacts {
    fun isFolded(step: TurnStepSnapshot): Boolean = step.browser?.text("foldedInto") != null

    fun card(step: TurnStepSnapshot): BrowserCard? {
        val card = step.browser?.get("card") as? JsonObject ?: return null
        val show = card["show"] as? JsonObject
        return BrowserCard(
            phase = phase(card.text("phase")),
            title = card.text("title").orEmpty(),
            steps = (card["steps"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.let(::cardStep) },
            showUrl = show?.text("url"),
            showTabId = show?.text("tabId"),
            count = (card["count"] as? JsonPrimitive)?.intOrNull ?: 0,
        )
    }

    private fun cardStep(o: JsonObject): BrowserCardStep? =
        o.text("label")?.let { BrowserCardStep(it, phase(o.text("phase"))) }

    private fun phase(wire: String?): PresentationPhase =
        PresentationPhase.entries.firstOrNull { it.name.equals(wire, ignoreCase = true) } ?: PresentationPhase.Completed

    private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
}
