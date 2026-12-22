package app.mokun.companion.navigation

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TitleCollapseTest {
    private val drag = NestedScrollSource.UserInput
    private val collapse = TitleCollapse().apply { measured(100) }

    @Test
    fun `the title takes the scroll until it is gone, the list gets the rest`() {
        assertEquals(-60f, collapse.onPreScroll(Offset(0f, -60f), drag).y)
        assertFalse(collapse.collapsed)
        assertEquals(-40f, collapse.onPreScroll(Offset(0f, -60f), drag).y)
        assertTrue(collapse.collapsed)
    }

    @Test
    fun `scrolling back brings the title only with what the list left over`() {
        collapse.onPreScroll(Offset(0f, -100f), drag)
        assertEquals(0f, collapse.onPreScroll(Offset(0f, 30f), drag).y)
        assertTrue(collapse.collapsed)
        assertEquals(30f, collapse.onPostScroll(Offset.Zero, Offset(0f, 30f), drag).y)
        assertFalse(collapse.collapsed)
    }

    @Test
    fun `a title not measured yet is not gone`() = assertFalse(TitleCollapse().collapsed)
}
