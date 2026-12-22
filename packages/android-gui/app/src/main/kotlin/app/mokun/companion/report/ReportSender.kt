package app.mokun.companion.report

import app.mokun.kit.report.AnswerReport
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

/** What became of a report. */
internal enum class ReportOutcome { Sent, Offline, Refused }

/** Sends a report straight from the phone, not through the computer: it must work while that one is out of reach. */
internal class ReportSender(private val client: OkHttpClient, private val endpoint: String = AnswerReport.ENDPOINT) {
    suspend fun send(report: AnswerReport): ReportOutcome = suspendCancellableCoroutine { continuation ->
        val body = report.toJson().toRequestBody("application/json".toMediaType())
        val call = client.newCall(Request.Builder().url(endpoint).post(body).build())
        continuation.invokeOnCancellation { call.cancel() }
        call.enqueue(
            object : Callback {
                override fun onFailure(call: Call, e: IOException) = continuation.resume(ReportOutcome.Offline)

                override fun onResponse(call: Call, response: Response) =
                    continuation.resume(response.use { if (it.isSuccessful) ReportOutcome.Sent else ReportOutcome.Refused })
            },
        )
    }

    companion object {
        /** The computer's own clients trust only its certificate; this one asks the public service. */
        val Default: ReportSender by lazy {
            ReportSender(OkHttpClient.Builder().callTimeout(30, TimeUnit.SECONDS).followRedirects(false).build())
        }
    }
}
