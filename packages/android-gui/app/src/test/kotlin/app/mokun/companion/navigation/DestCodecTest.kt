package app.mokun.companion.navigation

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class DestCodecTest {
    @Test
    fun `every destination survives being written and read back`() {
        val link = "mokun-companion://pair?url=https://studio.lan:8443&code=a b&fp=ab&exp=1"
        val all = listOf(
            Dest.Home,
            Dest.Computers,
            Dest.AddComputer(link = link, scan = true, replacing = "host 1"),
            Dest.AddComputer(),
            Dest.Page(ShellPage.Archive),
        )
        all.forEach { assertEquals(it, DestCodec.decode(DestCodec.encode(it))) }
    }

    @Test
    fun `a string no build wrote reads as nothing`() {
        assertNull(DestCodec.decode("page:Nowhere"))
        assertNull(DestCodec.decode("somewhere"))
    }

    @Test
    fun `the restored stack always starts at home`() {
        val restored = AppNavigator.Saver.restore(listOf("computers", "page:Library"))
        assertEquals(listOf<Dest>(Dest.Home), restored?.stack?.toList())
        val kept = AppNavigator.Saver.restore(listOf("home", "computers"))
        assertEquals(listOf(Dest.Home, Dest.Computers), kept?.stack?.toList())
    }

    @Test
    fun `a page replaces the open page and back never empties the stack`() {
        val nav = AppNavigator()
        nav.push(Dest.Page(ShellPage.Settings))
        nav.push(Dest.Page(ShellPage.Archive))
        assertEquals(listOf(Dest.Home, Dest.Page(ShellPage.Archive)), nav.stack.toList())
        assertEquals(true, nav.pop())
        assertEquals(false, nav.pop())
    }
}
