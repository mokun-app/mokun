package app.mokun.companion.browser

import app.mokun.companion.projects.bool
import app.mokun.companion.projects.long
import app.mokun.companion.projects.str
import app.mokun.companion.projects.sub
import kotlinx.serialization.json.JsonObject

/** What the phone shows of the DevTools log: counts only. The computer strips the rows for a paired phone, and picks stay there. */
data class BrowserDiagnostics(val errors: Int, val failedRequests: Int) {
    val isEmpty: Boolean get() = errors <= 0 && failedRequests <= 0

    /** One read of `browserPaneDevtools`. */
    sealed interface Reading {
        /** The cursor passed in still holds: the counts on screen stay. */
        data object Unchanged : Reading

        data class Counts(val counts: BrowserDiagnostics, val cursor: String?) : Reading

        data object Failed : Reading
    }

    companion object {
        /** Lenient: a reshaped count reads as zero, a refusal or no result as [Reading.Failed]. */
        fun read(result: JsonObject?): Reading {
            if (result == null || result.bool("success") == false) return Reading.Failed
            if (result.bool("unchanged") == true) return Reading.Unchanged
            fun count(log: String, key: String) = result.sub(log)?.sub("counts")?.long(key)?.toInt() ?: 0
            return Reading.Counts(BrowserDiagnostics(count("console", "error"), count("network", "failed")), result.str("cursor"))
        }
    }
}
