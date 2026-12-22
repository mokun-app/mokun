package app.mokun.companion.share

import android.content.Intent
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class ShareIntentsTest {
    private val context: android.content.Context = ApplicationProvider.getApplicationContext()

    @Test
    fun `only send intents are taken`() {
        assertTrue(ShareIntents.accepts(Intent(Intent.ACTION_SEND)))
        assertTrue(ShareIntents.accepts(Intent(Intent.ACTION_SEND_MULTIPLE)))
        assertFalse(ShareIntents.accepts(Intent(Intent.ACTION_VIEW)))
        assertFalse(ShareIntents.accepts(null))
    }

    @Test
    fun `text and subject come through, a link stays text`() {
        val intent = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "https://example.test/a").putExtra(Intent.EXTRA_SUBJECT, "A page")
        val content = ShareIntents.read(context, intent)
        assertEquals("https://example.test/a", content.text)
        assertEquals("A page", content.subject)
        assertEquals(0, content.sources.size)
    }

    @Test
    fun `file paths, our own provider and other schemes are refused, another app's content address is kept`() {
        val own = Uri.parse("content://${context.packageName}.files/x")
        val file = Uri.parse("file:///data/data/${context.packageName}/files/secret")
        val foreign = Uri.parse("content://media.example.test/picture/7")
        val intent = Intent(Intent.ACTION_SEND_MULTIPLE).setType("*/*")
            .putParcelableArrayListExtra(Intent.EXTRA_STREAM, arrayListOf(own, file, foreign))
        val content = ShareIntents.read(context, intent)
        assertEquals(1, content.sources.size)
        assertEquals(2, content.refused)
    }
}
