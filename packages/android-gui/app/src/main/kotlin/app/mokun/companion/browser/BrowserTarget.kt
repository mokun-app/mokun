package app.mokun.companion.browser

import androidx.compose.runtime.Immutable

/** Where the browser page goes when it opens: the tab [tabId], else the address [url]; neither only opens it. */
@Immutable
data class BrowserTarget(val url: String? = null, val tabId: String? = null)
