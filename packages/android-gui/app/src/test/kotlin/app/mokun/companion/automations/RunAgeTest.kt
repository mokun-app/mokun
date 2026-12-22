package app.mokun.companion.automations

import java.util.Locale
import org.junit.Test
import kotlin.test.assertEquals
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class RunAgeTest {
    private val now = 1_800_000_000_000L
    private val day = 86_400_000L

    private fun ago(millisBefore: Long, locale: Locale = Locale.GERMAN, abbreviated: Boolean = false) =
        RunAge.ago(now - millisBefore, now, locale, abbreviated)

    @Test
    fun `a month back reads in words, not as a date`() {
        assertEquals("letzten Monat", ago(40 * day))
        assertEquals("last month", ago(40 * day, Locale.ENGLISH))
    }

    @Test
    fun `the steps between an hour and a year each have their words`() {
        assertEquals("yesterday", ago(30 * 3_600_000L, Locale.ENGLISH))
        assertEquals("3 days ago", ago(3 * day, Locale.ENGLISH))
        assertEquals("last week", ago(9 * day, Locale.ENGLISH))
        assertEquals("2 weeks ago", ago(15 * day, Locale.ENGLISH))
        assertEquals("3 months ago", ago(100 * day, Locale.ENGLISH))
        assertEquals("last year", ago(400 * day, Locale.ENGLISH))
    }

    @Test
    fun `the short form keeps the unit short and starts in lower case`() {
        assertEquals("2 hr. ago", ago(2 * 3_600_000L, Locale.ENGLISH, abbreviated = true))
    }
}
