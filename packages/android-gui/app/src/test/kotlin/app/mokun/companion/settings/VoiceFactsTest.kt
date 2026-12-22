package app.mokun.companion.settings

import java.util.Locale
import kotlin.test.assertEquals
import org.junit.Test

class VoiceFactsTest {
    @Test
    fun `regions of one language read as one language, in the language of the phone`() {
        assertEquals(listOf("Deutsch", "Englisch"), VoiceFacts.names(listOf("en-US", "de-DE", "en-GB", "de-AT"), Locale.GERMANY))
        assertEquals(listOf("English", "German"), VoiceFacts.names(listOf("en-US", "de-DE", "en-GB", "de-AT"), Locale.US))
    }

    @Test
    fun `a tag the system cannot name is left out`() {
        assertEquals(listOf("French"), VoiceFacts.names(listOf("fr-FR", "und"), Locale.US))
    }
}
