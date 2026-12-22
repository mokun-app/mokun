package app.mokun.companion.browser

import app.mokun.companion.automations.AgentsLine
import app.mokun.companion.automations.AgentsReply
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Asks the computer for the console and request counts of the active tab when the tab or its log revision
 * moved, never per frame; [show] gets the counts to put on screen (null while there is nothing to show).
 */
internal class DiagnosticsWatch(
    private val line: AgentsLine,
    private val sessionId: String,
    private val scope: () -> CoroutineScope,
    private val show: (BrowserDiagnostics?) -> Unit,
) {
    private var key: String? = null
    private var cursor: String? = null
    private var job: Job? = null

    fun reset() {
        job?.cancel()
        job = null
        key = null
        cursor = null
    }

    fun watch(state: BrowserPaneState?) {
        val tabId = state?.activeTabId
        val revision = state?.logRevision
        if (tabId == null || revision == null) {
            if (key != null) { reset(); show(null) }
            return
        }
        val wanted = "$tabId#$revision"
        if (wanted == key) return
        key = wanted
        job?.cancel()
        val after = cursor
        job = scope().launch {
            val params = buildJsonObject { put("tabId", tabId); put("limit", 1); after?.let { put("cursor", it) } }
            val reply = line.call("browserPaneDevtools", params, sessionId)
            if (key != wanted) return@launch
            val result = (reply as? AgentsReply.Answered)?.result
            when (val reading = BrowserDiagnostics.read(result)) {
                BrowserDiagnostics.Reading.Unchanged, BrowserDiagnostics.Reading.Failed -> Unit
                is BrowserDiagnostics.Reading.Counts -> {
                    show(reading.counts.takeUnless { it.isEmpty })
                    cursor = reading.cursor
                }
            }
        }
    }
}
