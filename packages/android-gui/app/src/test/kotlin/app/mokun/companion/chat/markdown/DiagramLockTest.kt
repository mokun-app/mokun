package app.mokun.companion.chat.markdown

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DiagramLockTest {
    @Test
    fun `only our asset origin over https and under the web folder is answered`() {
        assertTrue(DiagramWeb.allows("https", "appassets.androidplatform.net", "/assets/web/katex.min.js"))
        assertFalse(DiagramWeb.allows("http", "appassets.androidplatform.net", "/assets/web/katex.min.js"))
        assertFalse(DiagramWeb.allows("https", "example.org", "/assets/web/katex.min.js"))
        assertFalse(DiagramWeb.allows("https", "appassets.androidplatform.net", "/assets/other/x.js"))
        assertFalse(DiagramWeb.allows("https", "appassets.androidplatform.net", "/assets/web/../secret"))
        assertFalse(DiagramWeb.allows("file", null, "/etc/hosts"))
    }

    @Test
    fun `model text reaches a script only as an escaped literal that cannot close the tag`() {
        val hostile = "</script><script>alert(1)</script>\"\\\n\u2028"
        val literal = DiagramHtml.scriptLiteral(hostile)
        assertFalse(literal.contains("<"))
        assertFalse(literal.contains(">"))
        assertFalse(literal.contains('\n'))
        assertFalse(literal.contains('\u2028'))
        assertEquals('"', literal.first())
        assertEquals('"', literal.last())
    }

    @Test
    fun `escaped text carries no markup`() {
        assertEquals("&lt;b&gt;a &amp; b&lt;/b&gt;", DiagramHtml.escapeText("<b>a & b</b>"))
    }
}
