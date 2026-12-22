package app.mokun.kit.browser

import java.text.BreakIterator
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** One `browserPaneInput` event of a touch client; coordinates are CSS px in the page viewport. */
public sealed interface PageInput {
    public data class Click(val x: Double, val y: Double, val button: String) : PageInput

    public data class Wheel(val x: Double, val y: Double, val deltaX: Double, val deltaY: Double) : PageInput

    /** A Playwright key name: "Enter", "Backspace". */
    public data class Key(val key: String) : PageInput

    public data class Text(val text: String) : PageInput

    /** The event object the computer reads. */
    public val payload: JsonObject
        get() = when (this) {
            is Click -> buildJsonObject { put("kind", "click"); put("x", x); put("y", y); put("button", button); put("clickCount", 1) }
            is Wheel -> buildJsonObject { put("kind", "wheel"); put("x", x); put("y", y); put("deltaX", deltaX); put("deltaY", deltaY) }
            is Key -> buildJsonObject { put("kind", "key"); put("key", key) }
            is Text -> buildJsonObject { put("kind", "text"); put("text", text) }
        }

    public companion object {
        /** The input an event object stands for; null for a kind this client does not send. */
        public fun of(payload: JsonObject): PageInput? {
            fun num(key: String): Double = (payload[key] as? JsonPrimitive)?.content?.toDoubleOrNull() ?: 0.0
            fun str(key: String): String = (payload[key] as? JsonPrimitive)?.content.orEmpty()
            return when (str("kind")) {
                "click" -> Click(num("x"), num("y"), str("button"))
                "wheel" -> Wheel(num("x"), num("y"), num("deltaX"), num("deltaY"))
                "key" -> Key(str("key"))
                "text" -> Text(str("text"))
                else -> null
            }
        }

        /**
         * The inputs for an edit of the typing field from [old] to [new]: Backspace for what disappeared past
         * the common prefix, then the new tail as text. Counted in grapheme clusters, the unit one Backspace deletes.
         */
        public fun editing(old: String, new: String): List<PageInput> {
            val before = graphemes(old)
            val after = graphemes(new)
            val prefix = before.zip(after).takeWhile { (a, b) -> a == b }.size
            val inputs = MutableList<PageInput>(before.size - prefix) { Key("Backspace") }
            val added = after.drop(prefix).joinToString("")
            if (added.isNotEmpty()) inputs += Text(added)
            return inputs
        }

        private fun graphemes(text: String): List<String> {
            if (text.isEmpty()) return emptyList()
            val breaks = BreakIterator.getCharacterInstance(java.util.Locale.ROOT).apply { setText(text) }
            val out = ArrayList<String>()
            var start = breaks.first()
            var end = breaks.next()
            while (end != BreakIterator.DONE) {
                out += text.substring(start, end)
                start = end
                end = breaks.next()
            }
            return out
        }
    }
}

/**
 * Pending input while one request is in flight. Order is kept; a burst collapses: a pan's wheel steps add up
 * (at the latest position) and typed text joins trailing text. Clicks and keys are never merged or dropped.
 */
public class PageInputQueue {
    private val items = ArrayDeque<PageInput>()

    public val pending: List<PageInput> get() = items.toList()

    public val isEmpty: Boolean get() = items.isEmpty()

    public fun enqueue(input: PageInput) {
        val last = items.lastOrNull()
        when {
            last is PageInput.Wheel && input is PageInput.Wheel ->
                items[items.lastIndex] = PageInput.Wheel(input.x, input.y, last.deltaX + input.deltaX, last.deltaY + input.deltaY)
            last is PageInput.Text && input is PageInput.Text -> items[items.lastIndex] = PageInput.Text(last.text + input.text)
            else -> items.addLast(input)
        }
    }

    public fun next(): PageInput? = items.removeFirstOrNull()

    public fun clear(): Unit = items.clear()
}
