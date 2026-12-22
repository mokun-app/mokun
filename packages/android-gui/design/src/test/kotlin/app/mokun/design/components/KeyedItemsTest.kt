package app.mokun.design.components

import kotlin.test.Test
import kotlin.test.assertEquals

class KeyedItemsTest {
    @Test
    fun `a repeated id gets a key of its own and the first keeps the plain one`() {
        assertEquals(listOf("plan.md", "map.png", "plan.md#2", "plan.md#3"), uniqueKeys(listOf("plan.md", "map.png", "plan.md", "plan.md")))
    }

    @Test
    fun `a counter never meets an id that already looks like it`() {
        assertEquals(listOf("a", "a#2", "a#3"), uniqueKeys(listOf("a", "a#2", "a")))
    }
}
