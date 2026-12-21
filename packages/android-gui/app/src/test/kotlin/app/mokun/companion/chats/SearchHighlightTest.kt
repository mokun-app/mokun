package app.mokun.companion.chats

import kotlin.test.Test
import kotlin.test.assertEquals

class SearchHighlightTest {
    @Test
    fun `a match ignores case and accents and points into the original text`() {
        assertEquals(listOf(4..7), SearchHighlight.ranges("Der Café-Plan", "cafe"))
        assertEquals(listOf(0..3), SearchHighlight.ranges("Plan", "PLAN"))
    }

    @Test
    fun `every occurrence is marked and an unmatched query marks nothing`() {
        assertEquals(listOf(0..1, 6..7), SearchHighlight.ranges("ab cd ab", "ab"))
        assertEquals(emptyList(), SearchHighlight.ranges("abc", "xyz"))
        assertEquals(emptyList(), SearchHighlight.ranges("abc", ""))
    }
}
