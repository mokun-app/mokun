package app.mokun.companion.chat.markdown

/** The inline reading of recent texts, so a block that did not change is never read again. */
internal class InlineCache(private val capacity: Int = CAPACITY) {
    private val entries = object : LinkedHashMap<String, InlineText>(capacity, LOAD_FACTOR, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, InlineText>) = size > capacity
    }

    @Synchronized
    fun read(text: String): InlineText = entries.getOrPut(text) { InlineMarkdown.parse(text) }

    private companion object {
        /** Blocks of the answers on screen and a few above them. @provenance design */
        const val CAPACITY = 512
        const val LOAD_FACTOR = 0.75f
    }
}
