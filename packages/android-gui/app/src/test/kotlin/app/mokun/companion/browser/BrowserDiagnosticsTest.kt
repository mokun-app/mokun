package app.mokun.companion.browser

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class BrowserDiagnosticsTest {
    private fun read(json: String?) = BrowserDiagnostics.read(json?.let { Json.parseToJsonElement(it) as JsonObject })

    @Test
    fun `counts of errors and failed requests with the cursor`() {
        val reading = read("""{"success":true,"cursor":"c2","console":{"counts":{"error":3}},"network":{"counts":{"failed":2}}}""")
        assertEquals(BrowserDiagnostics.Reading.Counts(BrowserDiagnostics(3, 2), "c2"), reading)
    }

    @Test
    fun `a reshaped count reads as zero and an empty log is empty`() {
        val reading = read("""{"console":{"counts":{"error":"many"}}}""") as BrowserDiagnostics.Reading.Counts
        assertTrue(reading.counts.isEmpty)
    }

    @Test
    fun `unchanged keeps what is on screen, a refusal or no answer is a failure`() {
        assertEquals(BrowserDiagnostics.Reading.Unchanged, read("""{"success":true,"unchanged":true}"""))
        assertEquals(BrowserDiagnostics.Reading.Failed, read("""{"success":false,"error":"x"}"""))
        assertEquals(BrowserDiagnostics.Reading.Failed, read(null))
    }
}
