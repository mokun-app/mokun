package app.mokun.companion.report

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import app.mokun.companion.chat.transcript.Themed
import app.mokun.kit.report.AnswerReport
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi", application = android.app.Application::class)
class AnswerReportSheetTest {
    @get:Rule
    val compose = createComposeRule()

    private val sent = CopyOnWriteArrayList<AnswerReport>()

    /** The service, answering each report with the next of [codes]; null is a phone without a connection. */
    private fun service(vararg codes: Int?): ReportSender {
        val answers = codes.toMutableList()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val code = answers.removeAt(0) ?: throw IOException("no connection")
            assertEquals(AnswerReport.ENDPOINT, chain.request().url.toString())
            val body = Buffer().also { chain.request().body!!.writeTo(it) }.readUtf8()
            sent += Json.decodeFromString<AnswerReport>(body)
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("").body("".toResponseBody()).build()
        }.build()
        return ReportSender(client)
    }

    private fun show(sender: ReportSender, onDismiss: () -> Unit = {}) {
        compose.setContent { Themed { AnswerReportSheet(ReportedAnswer("Example answer", "/models/example.gguf"), {}, onDismiss, sender) } }
    }

    private fun send() = compose.onNodeWithTag("ReportSend").performScrollTo().performClick()

    private fun awaitText(text: String) = compose.waitUntil(5_000) {
        compose.onAllNodes(androidx.compose.ui.test.hasText(text)).fetchSemanticsNodes().isNotEmpty()
    }

    @Test
    fun `a report needs a reason and leaves the answer's text out unless it is switched on`() {
        var closed = false
        show(service(204)) { closed = true }
        compose.onNodeWithTag("ReportSend").performScrollTo().assertIsNotEnabled()
        compose.onNodeWithTag("reason-misleading").performScrollTo().performClick()
        compose.onNodeWithTag("ReportSend").performScrollTo().assertIsEnabled()
        send()
        awaitText("Report received")
        assertEquals("misleading", sent.single().reason)
        assertEquals("example.gguf", sent.single().model)
        assertNull(sent.single().answer)
        assertNull(sent.single().note)
        compose.onNodeWithText("Done").performClick()
        compose.waitForIdle()
        assertEquals(true, closed)
    }

    @Test
    fun `what failed can be sent again with everything still filled in`() {
        show(service(null, 502, 204))
        compose.onNodeWithTag("reason-other").performScrollTo().performClick()
        compose.onNodeWithTag("ReportNote").performScrollTo().performTextInput("Example note")
        compose.onNodeWithTag("ReportWithAnswer").performScrollTo().performClick()
        send()
        awaitText("Not sent. Check your internet connection and try again.")
        send()
        awaitText("Reporting does not work right now. Try again later.")
        send()
        awaitText("Report received")
        compose.onNodeWithTag("ReportReceived").assertIsDisplayed()
        assertEquals("Example note", sent.last().note)
        assertEquals("Example answer", sent.last().answer)
    }
}
